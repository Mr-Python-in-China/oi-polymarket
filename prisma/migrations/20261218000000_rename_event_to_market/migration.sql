BEGIN;

ALTER TABLE "Event" RENAME TO "Market";
ALTER TABLE "Choice" RENAME COLUMN "eventId" TO "marketId";
ALTER TABLE "Order" RENAME COLUMN "eventId" TO "marketId";
ALTER TABLE "ExamPreference" RENAME COLUMN "eventId" TO "marketId";
ALTER TABLE "SettlementProfit" RENAME COLUMN "eventId" TO "marketId";

ALTER SEQUENCE "Event_id_seq" RENAME TO "Market_id_seq";
ALTER TABLE "Market" RENAME CONSTRAINT "Event_pkey" TO "Market_pkey";
ALTER TABLE "Market" RENAME CONSTRAINT "Event_createById_fkey" TO "Market_createById_fkey";
ALTER TABLE "Choice" RENAME CONSTRAINT "Choice_eventId_fkey" TO "Choice_marketId_fkey";
ALTER TABLE "Order" RENAME CONSTRAINT "Order_eventId_fkey" TO "Order_marketId_fkey";
ALTER TABLE "Order" RENAME CONSTRAINT "Order_choiceId_eventId_fkey" TO "Order_choiceId_marketId_fkey";
ALTER TABLE "ExamPreference" RENAME CONSTRAINT "ExamPreference_eventId_fkey" TO "ExamPreference_marketId_fkey";
ALTER TABLE "SettlementProfit" RENAME CONSTRAINT "SettlementProfit_eventId_fkey" TO "SettlementProfit_marketId_fkey";
ALTER TRIGGER valid_event ON "Market" RENAME TO valid_market;

ALTER INDEX "Choice_eventId_idx" RENAME TO "Choice_marketId_idx";
ALTER INDEX "Choice_id_eventId_key" RENAME TO "Choice_id_marketId_key";
ALTER INDEX "ExamPreference_eventId_idx" RENAME TO "ExamPreference_marketId_idx";
ALTER INDEX "Order_eventId_status_idx" RENAME TO "Order_marketId_status_idx";
ALTER INDEX "Order_userId_eventId_id_idx" RENAME TO "Order_userId_marketId_id_idx";
ALTER INDEX "Event_examAt_idx" RENAME TO "Market_examAt_idx";
ALTER INDEX "Event_seriesId_idx" RENAME TO "Market_seriesId_idx";
ALTER INDEX "Event_series_subject" RENAME TO "Market_series_subject";

ALTER FUNCTION check_event_shape() RENAME TO check_market_shape;
ALTER FUNCTION cancel_event_orders(BIGINT, BIGINT, TEXT) RENAME TO cancel_market_orders;
ALTER FUNCTION settle_event(BIGINT, BIGINT, BIGINT) RENAME TO settle_market;

CREATE OR REPLACE FUNCTION expire_exam_orders(cutoff TIMESTAMP DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n INTEGER := 0; o RECORD;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Market" WHERE "examHandledAt" IS NULL AND "examAt" <= COALESCE(cutoff,timezone('UTC',clock_timestamp()))) THEN RETURN 0; END IF;
 PERFORM pg_advisory_xact_lock(9212026);
 cutoff := COALESCE(cutoff,timezone('UTC',clock_timestamp()));
 FOR o IN
   WITH due AS (
     UPDATE "Market" SET "examHandledAt"=cutoff
     WHERE "examHandledAt" IS NULL AND "examAt"<=cutoff
     RETURNING id,"examAt"
   )
   SELECT ord.id,ord."userId" FROM due d
   JOIN "Order" ord ON ord."marketId"=d.id AND ord."createdAt"<d."examAt"
   JOIN "User" u ON ord."userId"=u.id
   LEFT JOIN "ExamPreference" p ON p."marketId"=d.id AND p."userId"=u.id
   WHERE ord.status IN ('OPEN','PARTIALLY_FILLED') AND COALESCE(p.enabled,u."autoCancel")
   ORDER BY ord.id
 LOOP
   PERFORM cancel_order(o."userId",o.id);
   UPDATE "Order" SET "examCancelled"=true WHERE id=o.id;
   n := n+1;
 END LOOP;
 RETURN n;
END $$;

CREATE OR REPLACE FUNCTION set_exam_preference(actor BIGINT, eid BIGINT, opt BOOLEAN)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE t TIMESTAMP(3);
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 t:=timezone('UTC',clock_timestamp());
 PERFORM expire_exam_orders(t);
 IF eid IS NULL THEN
   IF opt IS NULL THEN RAISE EXCEPTION 'Invalid option'; END IF;
   UPDATE "User" SET "autoCancel"=opt WHERE id=actor;
 ELSIF EXISTS(SELECT 1 FROM "Market" WHERE id=eid AND "examAt">t AND "examHandledAt" IS NULL) THEN
   IF opt IS NULL THEN
     DELETE FROM "ExamPreference" WHERE "userId"=actor AND "marketId"=eid;
   ELSE
     INSERT INTO "ExamPreference" VALUES(actor,eid,opt)
     ON CONFLICT ("userId","marketId") DO UPDATE SET enabled=EXCLUDED.enabled;
   END IF;
 ELSE
   RAISE EXCEPTION 'Exam already started';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION cancel_market_orders(actor BIGINT, eid BIGINT, token TEXT)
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
 IF NOT EXISTS(SELECT 1 FROM "Market" WHERE id=eid) THEN RAISE EXCEPTION 'Invalid event'; END IF;
 FOR o IN SELECT id FROM "Order" WHERE "userId"=actor AND "marketId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(actor,o.id);
   n:=n+1;
 END LOOP;
 INSERT INTO "MarketRequest" VALUES(actor,token,jsonb_build_object('cancel',eid::text,'count',n));
 RETURN n;
END $$;

CREATE OR REPLACE FUNCTION record_profit(eid BIGINT, payouts JSONB) RETURNS void LANGUAGE sql AS $$
 INSERT INTO "SettlementProfit" ("marketId","userId",amount)
 SELECT eid, leg.uid, sum(leg.sign * t.quantity * ((payouts->>t."choiceId"::text)::bigint - t.price))
 FROM "Trade" t
 JOIN "Order" m ON m.id=t."makerOrderId"
 JOIN "Order" a ON a.id=t."takerOrderId"
 CROSS JOIN LATERAL (VALUES (m."userId", CASE WHEN m.side='BUY' THEN 1 ELSE -1 END),
                           (a."userId", CASE WHEN a.side='BUY' THEN 1 ELSE -1 END)) AS leg(uid, sign)
 WHERE m."marketId"=eid AND m.backed AND a.backed
 GROUP BY leg.uid
 ON CONFLICT ("marketId","userId") DO UPDATE SET amount=EXCLUDED.amount
$$;

CREATE OR REPLACE FUNCTION record_winner_profit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."winnerId" IS NOT NULL THEN
   PERFORM record_profit(NEW.id,(SELECT jsonb_object_agg(id, CASE WHEN id=NEW."winnerId" THEN 1000 ELSE 0 END)
     FROM "Choice" WHERE "marketId"=NEW.id));
 ELSIF OLD."winnerId" IS NOT NULL THEN
   DELETE FROM "SettlementProfit" WHERE "marketId"=NEW.id;
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION enter_market(eid BIGINT) RETURNS TIMESTAMP LANGUAGE plpgsql AS $$
DECLARE accepted TIMESTAMP(3);
BEGIN
 PERFORM pg_advisory_xact_lock(9212026,hashint8(eid));
 -- The inner block releases its shared lock on the rare exam-boundary path.
 -- Never upgrade a held shared lock while other markets might also upgrade.
 BEGIN
   PERFORM pg_advisory_xact_lock_shared(9212026);
   accepted:=timezone('UTC',clock_timestamp());
   IF EXISTS (SELECT FROM "Market" WHERE "examHandledAt" IS NULL AND "examAt"<=accepted) THEN
     RAISE EXCEPTION USING ERRCODE='P0EXM', MESSAGE='Exam expiry due';
   END IF;
 EXCEPTION WHEN SQLSTATE 'P0EXM' THEN
   PERFORM pg_advisory_xact_lock(9212026);
   accepted:=timezone('UTC',clock_timestamp());
   PERFORM expire_exam_orders(accepted);
 END;
 RETURN accepted;
END $$;

CREATE OR REPLACE FUNCTION verify_market_shape(eid BIGINT, check_schedule BOOLEAN DEFAULT true) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e "Market"%ROWTYPE; roles "ChoiceRole"[];
BEGIN
 SELECT * INTO e FROM "Market" WHERE id=eid;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT array_agg(role ORDER BY role) INTO roles FROM "Choice" WHERE "marketId"=eid;
 IF e."valueMin" IS NOT NULL THEN
   IF roles IS DISTINCT FROM ARRAY['HIGH','LOW']::"ChoiceRole"[] THEN
     RAISE EXCEPTION 'Expected HIGH and LOW for market %',eid; END IF;
 ELSIF e."seriesId" IS NOT NULL THEN
   IF roles IS DISTINCT FROM ARRAY['YES','NO']::"ChoiceRole"[] THEN
     RAISE EXCEPTION 'Expected YES and NO for market %',eid; END IF;
   IF NOT check_schedule THEN RETURN; END IF;
   PERFORM pg_advisory_xact_lock(9212027,hashtext(e."seriesId"));
   IF EXISTS (SELECT FROM "Market" peer WHERE peer."seriesId"=e."seriesId" AND
      (peer."lockAt"<>e."lockAt" OR peer."examAt" IS DISTINCT FROM e."examAt"
       OR peer."seriesTitle"<>e."seriesTitle")) THEN
     RAISE EXCEPTION 'Conflicting series schedule or title'; END IF;
 ELSIF EXISTS (SELECT FROM "Choice" WHERE "marketId"=eid AND role<>'NORMAL') THEN
   RAISE EXCEPTION 'Unexpected role for ordinary market';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION check_choice_shape() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.role<>NEW.role OR OLD."marketId"<>NEW."marketId") THEN
   RAISE EXCEPTION 'Choice role and parent are immutable';
 END IF;
 PERFORM verify_market_shape(COALESCE(NEW."marketId",OLD."marketId"));
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION guard_market_trade() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT FROM "Market" WHERE id=NEW."marketId" AND ("seriesId" IS NOT NULL OR "valueMin" IS NOT NULL)) THEN
   PERFORM verify_market_shape(NEW."marketId",false);
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION record_numeric_profit(eid BIGINT) RETURNS void LANGUAGE sql AS $$
 SELECT record_profit(e.id,jsonb_object_agg(c.id,
   CASE WHEN c.role='HIGH' THEN high_payout(e."valueResult",e."valueMin",e."valueMax")
   ELSE 1000-high_payout(e."valueResult",e."valueMin",e."valueMax") END))
 FROM "Market" e JOIN "Choice" c ON c."marketId"=e.id
 WHERE e.id=eid AND e."valueResult" IS NOT NULL GROUP BY e.id
$$;

CREATE OR REPLACE FUNCTION settle_market(actor BIGINT, eid BIGINT, winner BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE e "Market"%ROWTYPE; o RECORD;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 IF NOT EXISTS (SELECT 1 FROM "User" WHERE id=actor AND role='ADMIN') THEN RAISE EXCEPTION 'Permission denied'; END IF;
 SELECT * INTO e FROM "Market" WHERE id=eid FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM "Choice" WHERE id=winner AND "marketId"=eid) THEN RAISE EXCEPTION 'Invalid winner'; END IF;
 IF e."valueMin" IS NOT NULL THEN RAISE EXCEPTION 'Expected numeric settlement'; END IF;
 IF e."winnerId"=winner THEN RETURN; END IF;
 IF e."settledAt" IS NOT NULL THEN RAISE EXCEPTION 'Already settled'; END IF;
 FOR o IN SELECT * FROM "Order" WHERE "marketId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(o."userId",o.id);
 END LOOP;
 UPDATE "User" u SET money=money+1000*p.quantity FROM "Position" p WHERE p."choiceId"=winner AND p."userId"=u.id;
 DELETE FROM "Position" WHERE "choiceId" IN (SELECT id FROM "Choice" WHERE "marketId"=eid);
 UPDATE "Market" SET "winnerId"=winner,"settledAt"=timezone('UTC',clock_timestamp()) WHERE id=eid;
END $$;

CREATE OR REPLACE FUNCTION settle_numeric(actor BIGINT, eid BIGINT, actual INTEGER)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE e "Market"%ROWTYPE; o RECORD; high_leg BIGINT; high_pay BIGINT;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 IF NOT EXISTS (SELECT 1 FROM "User" WHERE id=actor AND role='ADMIN') THEN RAISE EXCEPTION 'Permission denied'; END IF;
 SELECT * INTO e FROM "Market" WHERE id=eid FOR UPDATE;
 IF NOT FOUND OR e."valueMin" IS NULL OR actual IS NULL OR actual NOT BETWEEN e."valueMin" AND e."valueMax" THEN
   RAISE EXCEPTION 'Invalid numeric result';
 END IF;
 IF e."valueResult"=actual THEN RETURN; END IF;
 IF e."settledAt" IS NOT NULL THEN RAISE EXCEPTION 'Already settled'; END IF;
 PERFORM verify_market_shape(eid);
 SELECT id INTO STRICT high_leg FROM "Choice" WHERE "marketId"=eid AND role='HIGH';
 FOR o IN SELECT * FROM "Order" WHERE "marketId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(o."userId",o.id);
 END LOOP;
 high_pay:=high_payout(actual,e."valueMin",e."valueMax");
 WITH payouts AS (
   SELECT "userId",sum(quantity*CASE WHEN "choiceId"=high_leg THEN high_pay ELSE 1000-high_pay END)::bigint AS paid
   FROM "Position" WHERE "choiceId" IN (SELECT id FROM "Choice" WHERE "marketId"=eid) GROUP BY "userId"
 )
 UPDATE "User" u SET money=u.money+p.paid FROM payouts p WHERE u.id=p."userId";
 DELETE FROM "Position" WHERE "choiceId" IN (SELECT id FROM "Choice" WHERE "marketId"=eid);
 UPDATE "Market" SET "valueResult"=actual,"settledAt"=timezone('UTC',clock_timestamp()) WHERE id=eid;
 PERFORM record_numeric_profit(eid);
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
 PERFORM 1 FROM "Market" WHERE id=eid AND "settledAt" IS NULL AND "lockAt">timezone('UTC',clock_timestamp()) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Event is closed'; END IF;
 SELECT count(*) INTO n FROM "Choice" WHERE "marketId"=eid;
 IF n<2 THEN RAISE EXCEPTION 'Invalid set'; END IF;
 INSERT INTO "MarketRequest" VALUES(actor,token,detail);
 IF units>0 THEN
   UPDATE "User" SET money=money-1000*units WHERE id=actor AND money>=1000*units;
   IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
   INSERT INTO "Position" ("userId","choiceId",quantity) SELECT actor,id,units FROM "Choice" WHERE "marketId"=eid
   ON CONFLICT ("userId","choiceId") DO UPDATE SET quantity="Position".quantity+excluded.quantity;
 ELSE
   IF (SELECT count(*) FROM "Position" p JOIN "Choice" c ON c.id=p."choiceId"
       WHERE p."userId"=actor AND c."marketId"=eid AND p.quantity>=-units)<>n THEN
     RAISE EXCEPTION 'Insufficient holdings';
   END IF;
   UPDATE "Position" SET quantity=quantity+units WHERE "userId"=actor AND "choiceId" IN (SELECT id FROM "Choice" WHERE "marketId"=eid);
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
  resolved TIMESTAMP(3);
  accepted TIMESTAMP(3);
  buyer BIGINT; seller BIGINT;
BEGIN
  IF actor_id IS NULL OR event_id IS NULL OR choice_id IS NULL OR order_side IS NULL
    OR limit_price IS NULL OR limit_price NOT BETWEEN 0 AND 1000
    OR order_quantity IS NULL OR order_quantity NOT BETWEEN 1 AND 1000000
    OR request_key IS NULL OR length(trim(request_key)) = 0 OR length(request_key) > 128 THEN
    RAISE EXCEPTION 'Invalid order parameters' USING ERRCODE = '22023';
  END IF;
  accepted := enter_market(event_id);
  SELECT * INTO incoming FROM "Order" WHERE "userId" = actor_id AND "idempotencyKey" = request_key;
  IF FOUND THEN
    IF incoming."marketId" <> event_id OR incoming."choiceId" <> choice_id
      OR incoming.side <> order_side OR incoming.price <> limit_price OR incoming.quantity <> order_quantity THEN
      RAISE EXCEPTION 'Idempotency key reused with different parameters' USING ERRCODE = '22023';
    END IF;
    RETURN NEXT incoming;
    RETURN;
  END IF;
  SELECT event."lockAt", event."settledAt" INTO deadline, resolved FROM "Market" event
    JOIN "Choice" choice ON choice."marketId" = event.id
    WHERE event.id = event_id AND choice.id = choice_id FOR SHARE OF event, choice;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choice does not belong to event' USING ERRCODE = '22023';
  END IF;
  IF resolved IS NOT NULL OR deadline <= accepted THEN
    RAISE EXCEPTION 'Event is closed' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM "User" WHERE id IN (
    SELECT actor_id UNION
    SELECT "userId" FROM "Order" WHERE "choiceId"=choice_id AND side<>order_side
      AND status IN ('OPEN','PARTIALLY_FILLED')
      AND ((order_side='BUY' AND price<=limit_price) OR (order_side='SELL' AND price>=limit_price))
  ) ORDER BY id FOR NO KEY UPDATE;
  IF order_side='BUY' THEN
    UPDATE "User" SET money=money-limit_price*order_quantity WHERE id=actor_id AND money>=limit_price*order_quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
  ELSE
    UPDATE "Position" SET quantity=quantity-order_quantity WHERE "userId"=actor_id AND "choiceId"=choice_id AND quantity>=order_quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient holdings'; END IF;
  END IF;
  INSERT INTO "Order" ("userId", "marketId", "choiceId", side, price, quantity, "remainingQuantity", "idempotencyKey", "createdAt")
    VALUES (actor_id, event_id, choice_id, order_side, limit_price, order_quantity, order_quantity, request_key, accepted)
    RETURNING * INTO incoming;
  WHILE incoming."remainingQuantity" > 0 LOOP
    SELECT * INTO maker FROM "Order"
      WHERE "choiceId" = choice_id AND side <> order_side AND status IN ('OPEN','PARTIALLY_FILLED')
        AND ((order_side = 'BUY' AND price <= limit_price) OR (order_side = 'SELL' AND price >= limit_price))
      ORDER BY CASE WHEN order_side = 'BUY' THEN price ELSE -price END, id
      LIMIT 1 FOR UPDATE;
    EXIT WHEN NOT FOUND;
    matched_quantity := LEAST(incoming."remainingQuantity", maker."remainingQuantity");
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
