BEGIN;
ALTER TABLE "User" ADD COLUMN "autoCancel" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Event" ADD COLUMN "examAt" TIMESTAMP(3), ADD COLUMN "examHandledAt" TIMESTAMP(3),
 ADD CONSTRAINT exam_before_close CHECK ("examAt" IS NULL OR "examAt"<="lockAt");
ALTER TABLE "Order" ADD COLUMN "examCancelled" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "ExamPreference" (
 "userId" BIGINT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 "eventId" BIGINT NOT NULL REFERENCES "Event"(id) ON DELETE CASCADE,
 enabled BOOLEAN NOT NULL,
 PRIMARY KEY ("userId","eventId")
);
CREATE INDEX "ExamPreference_eventId_idx" ON "ExamPreference"("eventId");
CREATE INDEX "Event_examAt_idx" ON "Event"("examAt") WHERE "examAt" IS NOT NULL AND "examHandledAt" IS NULL;
CREATE INDEX "Order_eventId_status_idx" ON "Order"("eventId",status);

-- One irreversible decision per exam, serialized with matching and preference writes.
-- In particular an opt-out at the start cannot be undone by a later global toggle.
CREATE FUNCTION expire_exam_orders(cutoff TIMESTAMP DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n INTEGER := 0; o RECORD;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Event" WHERE "examHandledAt" IS NULL AND "examAt" <= COALESCE(cutoff,timezone('UTC',clock_timestamp()))) THEN RETURN 0; END IF;
 PERFORM pg_advisory_xact_lock(9212026);
 cutoff := COALESCE(cutoff,timezone('UTC',clock_timestamp()));
 FOR o IN
   WITH due AS (
     UPDATE "Event" SET "examHandledAt"=cutoff
     WHERE "examHandledAt" IS NULL AND "examAt"<=cutoff
     RETURNING id,"examAt"
   )
   SELECT ord.id,ord."userId" FROM due d
   JOIN "Order" ord ON ord."eventId"=d.id AND ord."createdAt"<d."examAt"
   JOIN "User" u ON ord."userId"=u.id
   LEFT JOIN "ExamPreference" p ON p."eventId"=d.id AND p."userId"=u.id
   WHERE ord.status IN ('OPEN','PARTIALLY_FILLED') AND COALESCE(p.enabled,u."autoCancel")
   ORDER BY ord.id
 LOOP
   PERFORM cancel_order(o."userId",o.id);
   UPDATE "Order" SET "examCancelled"=true WHERE id=o.id;
   n := n+1;
 END LOOP;
 RETURN n;
END $$;

CREATE FUNCTION set_exam_preference(actor BIGINT, eid BIGINT, opt BOOLEAN)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE t TIMESTAMP(3);
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 t:=timezone('UTC',clock_timestamp());
 PERFORM expire_exam_orders(t);
 IF eid IS NULL THEN
   IF opt IS NULL THEN RAISE EXCEPTION 'Invalid option'; END IF;
   UPDATE "User" SET "autoCancel"=opt WHERE id=actor;
 ELSIF EXISTS(SELECT 1 FROM "Event" WHERE id=eid AND "examAt">t AND "examHandledAt" IS NULL) THEN
   IF opt IS NULL THEN
     DELETE FROM "ExamPreference" WHERE "userId"=actor AND "eventId"=eid;
   ELSE
     INSERT INTO "ExamPreference" VALUES(actor,eid,opt)
     ON CONFLICT ("userId","eventId") DO UPDATE SET enabled=EXCLUDED.enabled;
   END IF;
 ELSE
   RAISE EXCEPTION 'Exam already started';
 END IF;
END $$;

CREATE FUNCTION cancel_event_orders(actor BIGINT, eid BIGINT, token TEXT)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE o RECORD; n INTEGER := 0; prior JSONB;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 PERFORM expire_exam_orders();
 SELECT payload INTO prior FROM "MarketRequest" WHERE "userId"=actor AND "requestKey"=token;
 IF FOUND THEN
   IF prior->>'cancel' IS DISTINCT FROM eid::text THEN RAISE EXCEPTION 'Idempotency key reused'; END IF;
   RETURN (prior->>'count')::integer;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM "Event" WHERE id=eid) THEN RAISE EXCEPTION 'Invalid event'; END IF;
 FOR o IN SELECT id FROM "Order" WHERE "userId"=actor AND "eventId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(actor,o.id);
   n:=n+1;
 END LOOP;
 INSERT INTO "MarketRequest" VALUES(actor,token,jsonb_build_object('cancel',eid::text,'count',n));
 RETURN n;
END $$;

-- The scheduler is a cleanup path. The same expiry runs before matching,
-- collateral operations, settings changes and reads without requiring pg_cron.
DO $block$
BEGIN
 IF EXISTS (SELECT FROM pg_extension WHERE extname='pg_cron') AND current_database()=current_setting('cron.database_name',true) THEN
   PERFORM cron.schedule('oi-expire-exam-orders','* * * * *','SELECT public.expire_exam_orders();');
 END IF;
END $block$;

CREATE OR REPLACE FUNCTION exchange_set(actor BIGINT, eid BIGINT, units BIGINT, token TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  detail JSONB := jsonb_build_array(eid, units);
  prior JSONB;
  n INTEGER;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 PERFORM expire_exam_orders();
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
  PERFORM pg_advisory_xact_lock(9212026);
  accepted := timezone('UTC',clock_timestamp());
  PERFORM expire_exam_orders(accepted);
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
