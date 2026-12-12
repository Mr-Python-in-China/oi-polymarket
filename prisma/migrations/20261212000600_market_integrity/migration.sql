BEGIN;

-- Bound each sparkline by an index seek, even when a market has a long history.
ALTER TABLE "Trade" ADD COLUMN "choiceId" BIGINT REFERENCES "Choice"(id);
UPDATE "Trade" t SET "choiceId"=maker."choiceId"
FROM "Order" maker WHERE maker.id=t."makerOrderId";
ALTER TABLE "Trade" ALTER COLUMN "choiceId" SET NOT NULL;
CREATE INDEX "Trade_choiceId_id_idx" ON "Trade"("choiceId",id DESC);
CREATE INDEX "Order_live_quotes" ON "Order"("choiceId",side,price)
 INCLUDE ("remainingQuantity","userId") WHERE status IN ('OPEN','PARTIALLY_FILLED');
CREATE INDEX "Order_userId_id_idx" ON "Order"("userId",id DESC);
CREATE INDEX "Order_userId_eventId_id_idx" ON "Order"("userId","eventId",id DESC);
ALTER TABLE "Choice" ADD COLUMN "tradedVolume" BIGINT NOT NULL DEFAULT 0;
UPDATE "Choice" c SET "tradedVolume"=v.amount FROM (
 SELECT "choiceId",sum(price*quantity) AS amount FROM "Trade" GROUP BY 1
) v WHERE c.id=v."choiceId";
CREATE FUNCTION sync_trade_volume() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN
   UPDATE "Choice" SET "tradedVolume"="tradedVolume"-OLD.price*OLD.quantity WHERE id=OLD."choiceId";
 END IF;
 IF TG_OP <> 'DELETE' THEN
   UPDATE "Choice" SET "tradedVolume"="tradedVolume"+NEW.price*NEW.quantity WHERE id=NEW."choiceId";
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER trade_volume AFTER INSERT OR DELETE OR UPDATE OF price,quantity,"choiceId"
 ON "Trade" FOR EACH ROW EXECUTE FUNCTION sync_trade_volume();

-- Only backed fills have a canonical UTC taker acceptance timestamp.
-- The early unbacked history never exchanged cash. Leave its clock untouched.
UPDATE "Trade" t SET "createdAt"=o."createdAt" FROM "Order" o
 WHERE o.id=t."takerOrderId" AND o.backed AND t."createdAt"<>o."createdAt";

-- A complete set costs and pays exactly 1000. Minting and merging therefore
-- contribute zero net profit. Each backed trade transfers (payout-price)*qty
-- to the buyer and its negative to the seller, including sales of minted legs.
CREATE TABLE "SettlementProfit"(
 "eventId" BIGINT NOT NULL REFERENCES "Event"(id) ON DELETE CASCADE,
 "userId" BIGINT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 amount BIGINT NOT NULL,
 PRIMARY KEY ("eventId","userId")
);
CREATE FUNCTION record_profit(eid BIGINT, payouts JSONB) RETURNS void LANGUAGE sql AS $$
 INSERT INTO "SettlementProfit" ("eventId","userId",amount)
 SELECT eid, leg.uid, sum(leg.sign * t.quantity * ((payouts->>t."choiceId"::text)::bigint - t.price))
 FROM "Trade" t
 JOIN "Order" m ON m.id=t."makerOrderId"
 JOIN "Order" a ON a.id=t."takerOrderId"
 CROSS JOIN LATERAL (VALUES (m."userId", CASE WHEN m.side='BUY' THEN 1 ELSE -1 END),
                           (a."userId", CASE WHEN a.side='BUY' THEN 1 ELSE -1 END)) AS leg(uid, sign)
 WHERE m."eventId"=eid AND m.backed AND a.backed
 GROUP BY leg.uid
 ON CONFLICT ("eventId","userId") DO UPDATE SET amount=EXCLUDED.amount
$$;
CREATE FUNCTION record_winner_profit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."winnerId" IS NOT NULL THEN
   PERFORM record_profit(NEW.id,(SELECT jsonb_object_agg(id, CASE WHEN id=NEW."winnerId" THEN 1000 ELSE 0 END)
     FROM "Choice" WHERE "eventId"=NEW.id));
 ELSIF OLD."winnerId" IS NOT NULL THEN
   DELETE FROM "SettlementProfit" WHERE "eventId"=NEW.id;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER record_winner AFTER UPDATE OF "winnerId" ON "Event"
 FOR EACH ROW EXECUTE FUNCTION record_winner_profit();
SELECT record_profit(e.id, jsonb_object_agg(c.id, CASE WHEN c.id=e."winnerId" THEN 1000 ELSE 0 END))
 FROM "Event" e JOIN "Choice" c ON e.id=c."eventId" WHERE e."winnerId" IS NOT NULL GROUP BY e.id;

-- Normal submissions can run in parallel in unrelated markets. The 2-int
-- lock space is separate from the shared/exclusive maintenance gate. Global
-- jobs (settlement, cancellation and preference changes) take only that gate.
CREATE FUNCTION enter_market(eid BIGINT) RETURNS TIMESTAMP LANGUAGE plpgsql AS $$
DECLARE accepted TIMESTAMP(3);
BEGIN
 PERFORM pg_advisory_xact_lock(9212026,hashint8(eid));
 -- The inner block releases its shared lock on the rare exam-boundary path.
 -- Never upgrade a held shared lock while other markets might also upgrade.
 BEGIN
   PERFORM pg_advisory_xact_lock_shared(9212026);
   accepted:=timezone('UTC',clock_timestamp());
   IF EXISTS (SELECT FROM "Event" WHERE "examHandledAt" IS NULL AND "examAt"<=accepted) THEN
     RAISE EXCEPTION USING ERRCODE='P0EXM', MESSAGE='Exam expiry due';
   END IF;
 EXCEPTION WHEN SQLSTATE 'P0EXM' THEN
   PERFORM pg_advisory_xact_lock(9212026);
   accepted:=timezone('UTC',clock_timestamp());
   PERFORM expire_exam_orders(accepted);
 END;
 RETURN accepted;
END $$;
CREATE OR REPLACE FUNCTION exchange_set(actor BIGINT, eid BIGINT, units BIGINT, token TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  detail JSONB := jsonb_build_array(eid, units);
  prior JSONB;
  n INTEGER;
BEGIN
 PERFORM enter_market(eid);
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


CREATE OR REPLACE FUNCTION submit_order(
  actor_id BIGINT, event_id BIGINT, choice_id BIGINT, order_side "OrderSide",
  limit_price INTEGER, order_quantity BIGINT, request_key TEXT
) RETURNS SETOF "Order" LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  incoming "Order"%ROWTYPE;
  maker "Order"%ROWTYPE;
  matched_quantity BIGINT;
  deadline TIMESTAMP(3);
  accepted TIMESTAMP(3);
  buyer BIGINT; seller BIGINT;
BEGIN
  -- Validate here too: callers can invoke SQL without the application validator.
  IF actor_id IS NULL OR event_id IS NULL OR choice_id IS NULL OR order_side IS NULL
    OR limit_price IS NULL OR limit_price NOT BETWEEN 0 AND 1000
    OR order_quantity IS NULL OR order_quantity NOT BETWEEN 1 AND 1000000
    OR request_key IS NULL OR length(trim(request_key)) = 0 OR length(request_key) > 128 THEN
    RAISE EXCEPTION 'Invalid order parameters' USING ERRCODE = '22023';
  END IF;
  accepted := enter_market(event_id);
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
  IF deadline <= accepted THEN
    RAISE EXCEPTION 'Event is closed' USING ERRCODE = '22023';
  END IF;
  -- For a crossing order, lock the wallets in a stable order across markets.
  PERFORM 1 FROM "User" WHERE id IN (
    SELECT actor_id UNION
    SELECT "userId" FROM "Order" WHERE "choiceId"=choice_id AND side<>order_side
      AND status IN ('OPEN','PARTIALLY_FILLED')
      AND ((order_side='BUY' AND price<=limit_price) OR (order_side='SELL' AND price>=limit_price))
  ) ORDER BY id FOR NO KEY UPDATE;
  -- Reserve the entire limit cost or existing shares. Price improvement goes back to the buyer.
  IF order_side='BUY' THEN
    UPDATE "User" SET money=money-limit_price*order_quantity WHERE id=actor_id AND money>=limit_price*order_quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
  ELSE
    UPDATE "Position" SET quantity=quantity-order_quantity WHERE "userId"=actor_id AND "choiceId"=choice_id AND quantity>=order_quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient holdings'; END IF;
  END IF;
  INSERT INTO "Order" ("userId", "eventId", "choiceId", side, price, quantity, "remainingQuantity", "idempotencyKey", "createdAt")
    VALUES (actor_id, event_id, choice_id, order_side, limit_price, order_quantity, order_quantity, request_key, accepted)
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
    INSERT INTO "Trade" ("makerOrderId", "takerOrderId", price, quantity, "choiceId", "createdAt")
      VALUES (maker.id, incoming.id, maker.price, matched_quantity, choice_id, accepted);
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
      "updatedAt" = accepted
      WHERE id IN (maker.id, incoming.id);
    incoming."remainingQuantity" := incoming."remainingQuantity" - matched_quantity;
  END LOOP;
  RETURN QUERY SELECT * FROM "Order" WHERE id = incoming.id;
END;
$$;



COMMIT;
