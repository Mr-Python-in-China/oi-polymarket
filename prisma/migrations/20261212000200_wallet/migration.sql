BEGIN;
-- Historical trades remain visible but did not exchange cash or inventory. Never pay them out.
ALTER TABLE "Order" DROP CONSTRAINT "Order_check1",
 ADD COLUMN "backed" BOOLEAN NOT NULL DEFAULT false,
 ADD CONSTRAINT "Order_status_quantity" CHECK (
 (status='OPEN' AND "remainingQuantity"=quantity) OR
 (status='PARTIALLY_FILLED' AND "remainingQuantity">0 AND "remainingQuantity"<quantity) OR
 (status='FILLED' AND "remainingQuantity"=0) OR
 (status='CANCELLED' AND "remainingQuantity">0));
UPDATE "Order" SET status='CANCELLED', "updatedAt"=CURRENT_TIMESTAMP WHERE "remainingQuantity">0;
ALTER TABLE "Order" ALTER COLUMN "backed" SET DEFAULT true;
ALTER TABLE "User" ADD CONSTRAINT nonnegative_balance CHECK (money>=0);
ALTER TABLE "Event" ADD COLUMN category TEXT NOT NULL DEFAULT '其他',
 ADD COLUMN "winnerId" BIGINT, ADD COLUMN "settledAt" TIMESTAMP(3),
 ADD CONSTRAINT resolution_pair CHECK (("winnerId" IS NULL)=("settledAt" IS NULL)),
 ADD CONSTRAINT winning_choice FOREIGN KEY ("winnerId",id) REFERENCES "Choice"(id,"eventId");

CREATE TABLE "Position" (
 "userId" BIGINT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 "choiceId" BIGINT NOT NULL REFERENCES "Choice"(id) ON DELETE CASCADE,
 quantity BIGINT NOT NULL CHECK (quantity >= 0),
 PRIMARY KEY ("userId","choiceId")
);
CREATE INDEX "Position_choiceId_idx" ON "Position"("choiceId");
CREATE INDEX "Order_userId_status_idx" ON "Order"("userId",status);
CREATE TABLE "MarketRequest" (
 "userId" BIGINT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 "requestKey" VARCHAR(128) NOT NULL,
 payload JSONB NOT NULL,
 PRIMARY KEY ("userId","requestKey")
);

-- All wallet mutations take this transaction lock before any row locks. This also
-- serializes settlement vs. cancellation and orders on different outcomes.
CREATE FUNCTION exchange_set(actor BIGINT, eid BIGINT, units BIGINT, token TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  detail JSONB := jsonb_build_array(eid, units);
  prior JSONB;
  n INTEGER;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 IF units IS NULL OR units = 0 OR units NOT BETWEEN -1000000 AND 1000000
 OR token IS NULL OR length(trim(token)) NOT BETWEEN 1 AND 128 THEN RAISE EXCEPTION 'Invalid set'; END IF;
 SELECT payload INTO prior FROM "MarketRequest" WHERE "userId"=actor AND "requestKey"=token;
 IF FOUND THEN
   IF prior <> detail THEN RAISE EXCEPTION 'Idempotency key reused with different parameters'; END IF;
   RETURN;
 END IF;
 PERFORM 1 FROM "Event" WHERE id=eid AND "winnerId" IS NULL AND "lockAt">timezone('UTC',clock_timestamp()) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Event is closed'; END IF;
 SELECT count(*) INTO n FROM "Choice" WHERE "eventId"=eid;
 IF n<2 THEN RAISE EXCEPTION 'Invalid set'; END IF;
 INSERT INTO "MarketRequest" VALUES(actor,token,detail);
 IF units>0 THEN
   UPDATE "User" SET money=money-1000*units WHERE id=actor AND money>=1000*units;
   IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
   INSERT INTO "Position" ("userId","choiceId",quantity) SELECT actor,id,units FROM "Choice" WHERE "eventId"=eid
   ON CONFLICT ("userId","choiceId") DO UPDATE SET quantity="Position".quantity+excluded.quantity;
 ELSE
   IF (SELECT count(*) FROM "Position" p JOIN "Choice" c ON c.id=p."choiceId"
       WHERE p."userId"=actor AND c."eventId"=eid AND p.quantity>=-units)<>n THEN
     RAISE EXCEPTION 'Insufficient holdings';
   END IF;
   UPDATE "Position" SET quantity=quantity+units WHERE "userId"=actor AND "choiceId" IN (SELECT id FROM "Choice" WHERE "eventId"=eid);
   UPDATE "User" SET money=money-1000*units WHERE id=actor;
 END IF;
END $$;

CREATE FUNCTION cancel_order(actor BIGINT, oid BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o "Order"%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 SELECT * INTO o FROM "Order" WHERE id=oid AND "userId"=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Permission denied'; END IF;
 IF o.status='CANCELLED' THEN RETURN; END IF;
 IF o.status='FILLED' THEN RAISE EXCEPTION 'Order already filled'; END IF;
 IF o.side='BUY' THEN
   UPDATE "User" SET money=money+o.price*o."remainingQuantity" WHERE id=actor;
 ELSE
   UPDATE "Position" SET quantity=quantity+o."remainingQuantity" WHERE "userId"=actor AND "choiceId"=o."choiceId";
   IF NOT FOUND THEN RAISE EXCEPTION 'Missing holding'; END IF;
 END IF;
 UPDATE "Order" SET status='CANCELLED',"updatedAt"=timezone('UTC',clock_timestamp()) WHERE id=oid;
END $$;

CREATE FUNCTION settle_event(actor BIGINT,eid BIGINT,winner BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE e "Event"%ROWTYPE; o RECORD;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 IF NOT EXISTS (SELECT 1 FROM "User" WHERE id=actor AND role='ADMIN') THEN RAISE EXCEPTION 'Permission denied'; END IF;
 SELECT * INTO e FROM "Event" WHERE id=eid FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM "Choice" WHERE id=winner AND "eventId"=eid) THEN RAISE EXCEPTION 'Invalid winner'; END IF;
 IF e."winnerId"=winner THEN RETURN; END IF;
 IF e."winnerId" IS NOT NULL THEN RAISE EXCEPTION 'Already settled'; END IF;
 IF e."lockAt">timezone('UTC',clock_timestamp()) THEN RAISE EXCEPTION 'Still open'; END IF;
 FOR o IN SELECT * FROM "Order" WHERE "eventId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(o."userId",o.id);
 END LOOP;
 UPDATE "User" u SET money=money+1000*p.quantity FROM "Position" p WHERE p."choiceId"=winner AND p."userId"=u.id;
 DELETE FROM "Position" WHERE "choiceId" IN (SELECT id FROM "Choice" WHERE "eventId"=eid);
 UPDATE "Event" SET "winnerId"=winner,"settledAt"=timezone('UTC',clock_timestamp()) WHERE id=eid;
END $$;
-- All writes participate in the caller's transaction; any error rolls them back together.
CREATE OR REPLACE FUNCTION submit_order(
  actor_id BIGINT, event_id BIGINT, choice_id BIGINT, order_side "OrderSide",
  limit_price INTEGER, order_quantity BIGINT, request_key TEXT
) RETURNS SETOF "Order" LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  incoming "Order"%ROWTYPE;
  maker "Order"%ROWTYPE;
  matched_quantity BIGINT;
  deadline TIMESTAMP(3);
  buyer BIGINT; seller BIGINT;
BEGIN
  -- Validate here too: callers can invoke SQL without the application validator.
  IF actor_id IS NULL OR event_id IS NULL OR choice_id IS NULL OR order_side IS NULL
    OR limit_price IS NULL OR limit_price NOT BETWEEN 0 AND 1000
    OR order_quantity IS NULL OR order_quantity NOT BETWEEN 1 AND 1000000
    OR request_key IS NULL OR length(trim(request_key)) = 0 OR length(request_key) > 128 THEN
    RAISE EXCEPTION 'Invalid order parameters' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(9212026);
  SELECT * INTO incoming FROM "Order" WHERE "userId" = actor_id AND "idempotencyKey" = request_key;
  IF FOUND THEN
    -- An identical retry returns current state, even after the event deadline.
    IF incoming."eventId" <> event_id OR incoming."choiceId" <> choice_id
      OR incoming.side <> order_side OR incoming.price <> limit_price OR incoming.quantity <> order_quantity THEN
      RAISE EXCEPTION 'Idempotency key reused with different parameters' USING ERRCODE = '22023';
    END IF;
    RETURN NEXT incoming;
    RETURN;
  END IF;

  -- Keep event/choice metadata stable until this submission finishes.
  SELECT event."lockAt" INTO deadline FROM "Event" event
    JOIN "Choice" choice ON choice."eventId" = event.id
    WHERE event.id = event_id AND choice.id = choice_id AND event."winnerId" IS NULL FOR SHARE OF event, choice;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choice does not belong to event' USING ERRCODE = '22023';
  END IF;
  -- Use wall-clock time so time spent waiting for the lock counts toward the deadline.
  IF deadline <= timezone('UTC',clock_timestamp()) THEN
    RAISE EXCEPTION 'Event is closed' USING ERRCODE = '22023';
  END IF;
  -- Reserve the entire limit cost or existing shares. Price improvement goes back to the buyer.
  IF order_side='BUY' THEN
    UPDATE "User" SET money=money-limit_price*order_quantity WHERE id=actor_id AND money>=limit_price*order_quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
  ELSE
    UPDATE "Position" SET quantity=quantity-order_quantity WHERE "userId"=actor_id AND "choiceId"=choice_id AND quantity>=order_quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient holdings'; END IF;
  END IF;
  INSERT INTO "Order" ("userId", "eventId", "choiceId", side, price, quantity, "remainingQuantity", "idempotencyKey")
    VALUES (actor_id, event_id, choice_id, order_side, limit_price, order_quantity, order_quantity, request_key)
    RETURNING * INTO incoming;
  WHILE incoming."remainingQuantity" > 0 LOOP
    -- Buy takes the lowest ask; sell takes the highest bid. IDs break price ties
    -- in insertion order because all submissions for this choice hold the same lock.
    SELECT * INTO maker FROM "Order"
      WHERE "choiceId" = choice_id AND side <> order_side AND "userId"<>actor_id AND status IN ('OPEN','PARTIALLY_FILLED')
        AND ((order_side = 'BUY' AND price <= limit_price) OR (order_side = 'SELL' AND price >= limit_price))
      ORDER BY CASE WHEN order_side = 'BUY' THEN price ELSE -price END, id
      LIMIT 1 FOR UPDATE;
    -- No compatible maker: leave the remainder for a future incoming order.
    EXIT WHEN NOT FOUND;
    matched_quantity := LEAST(incoming."remainingQuantity", maker."remainingQuantity");
    -- Execute at the resting maker's price, not the incoming limit price.
    INSERT INTO "Trade" ("makerOrderId", "takerOrderId", price, quantity)
      VALUES (maker.id, incoming.id, maker.price, matched_quantity);
    buyer := CASE WHEN order_side='BUY' THEN actor_id ELSE maker."userId" END;
    seller := CASE WHEN order_side='SELL' THEN actor_id ELSE maker."userId" END;
    UPDATE "User" SET money=money+maker.price*matched_quantity WHERE id=seller;
    IF order_side='BUY' AND limit_price>maker.price THEN
      UPDATE "User" SET money=money+(limit_price-maker.price)*matched_quantity WHERE id=buyer;
    END IF;
    INSERT INTO "Position" VALUES(buyer,choice_id,matched_quantity)
      ON CONFLICT ("userId","choiceId") DO UPDATE SET quantity="Position".quantity+excluded.quantity;
    -- Both orders consume the same quantity; SET expressions read pre-update values.
    UPDATE "Order" SET
      "remainingQuantity" = "remainingQuantity" - matched_quantity,
      status = CASE WHEN "remainingQuantity" = matched_quantity THEN 'FILLED'::"OrderStatus" ELSE 'PARTIALLY_FILLED'::"OrderStatus" END,
      "updatedAt" = clock_timestamp()
      WHERE id IN (maker.id, incoming.id);
    incoming."remainingQuantity" := incoming."remainingQuantity" - matched_quantity;
  END LOOP;
  RETURN QUERY SELECT * FROM "Order" WHERE id = incoming.id;
END;
$$;


COMMIT;
