BEGIN;

CREATE OR REPLACE FUNCTION settle_event(actor BIGINT, eid BIGINT, winner BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE e "Event"%ROWTYPE; o RECORD;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 IF NOT EXISTS (SELECT 1 FROM "User" WHERE id=actor AND role='ADMIN') THEN RAISE EXCEPTION 'Permission denied'; END IF;
 SELECT * INTO e FROM "Event" WHERE id=eid FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM "Choice" WHERE id=winner AND "eventId"=eid) THEN RAISE EXCEPTION 'Invalid winner'; END IF;
 IF e."valueMin" IS NOT NULL THEN RAISE EXCEPTION 'Expected numeric settlement'; END IF;
 IF e."winnerId"=winner THEN RETURN; END IF;
 IF e."settledAt" IS NOT NULL THEN RAISE EXCEPTION 'Already settled'; END IF;
 FOR o IN SELECT * FROM "Order" WHERE "eventId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(o."userId",o.id);
 END LOOP;
 UPDATE "User" u SET money=money+1000*p.quantity FROM "Position" p WHERE p."choiceId"=winner AND p."userId"=u.id;
 DELETE FROM "Position" WHERE "choiceId" IN (SELECT id FROM "Choice" WHERE "eventId"=eid);
 UPDATE "Event" SET "winnerId"=winner,"settledAt"=timezone('UTC',clock_timestamp()) WHERE id=eid;
END $$;

CREATE OR REPLACE FUNCTION settle_numeric(actor BIGINT, eid BIGINT, actual INTEGER)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE e "Event"%ROWTYPE; o RECORD; high_leg BIGINT; high_pay BIGINT;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 IF NOT EXISTS (SELECT 1 FROM "User" WHERE id=actor AND role='ADMIN') THEN RAISE EXCEPTION 'Permission denied'; END IF;
 SELECT * INTO e FROM "Event" WHERE id=eid FOR UPDATE;
 IF NOT FOUND OR e."valueMin" IS NULL OR actual IS NULL OR actual NOT BETWEEN e."valueMin" AND e."valueMax" THEN
   RAISE EXCEPTION 'Invalid numeric result';
 END IF;
 IF e."valueResult"=actual THEN RETURN; END IF;
 IF e."settledAt" IS NOT NULL THEN RAISE EXCEPTION 'Already settled'; END IF;
 PERFORM verify_market_shape(eid);
 SELECT id INTO STRICT high_leg FROM "Choice" WHERE "eventId"=eid AND role='HIGH';
 FOR o IN SELECT * FROM "Order" WHERE "eventId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(o."userId",o.id);
 END LOOP;
 high_pay:=high_payout(actual,e."valueMin",e."valueMax");
 WITH payouts AS (
   SELECT "userId",sum(quantity*CASE WHEN "choiceId"=high_leg THEN high_pay ELSE 1000-high_pay END)::bigint AS paid
   FROM "Position" WHERE "choiceId" IN (SELECT id FROM "Choice" WHERE "eventId"=eid) GROUP BY "userId"
 )
 UPDATE "User" u SET money=u.money+p.paid FROM payouts p WHERE u.id=p."userId";
 DELETE FROM "Position" WHERE "choiceId" IN (SELECT id FROM "Choice" WHERE "eventId"=eid);
 UPDATE "Event" SET "valueResult"=actual,"settledAt"=timezone('UTC',clock_timestamp()) WHERE id=eid;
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
 PERFORM 1 FROM "Event" WHERE id=eid AND "settledAt" IS NULL AND "lockAt">timezone('UTC',clock_timestamp()) FOR UPDATE;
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
   IF incoming."eventId" <> event_id OR incoming."choiceId" <> choice_id
     OR incoming.side <> order_side OR incoming.price <> limit_price OR incoming.quantity <> order_quantity THEN
     RAISE EXCEPTION 'Idempotency key reused with different parameters' USING ERRCODE = '22023';
   END IF;
   RETURN NEXT incoming;
   RETURN;
 END IF;
 SELECT event."lockAt", event."settledAt" INTO deadline, resolved FROM "Event" event
   JOIN "Choice" choice ON choice."eventId" = event.id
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
 INSERT INTO "Order" ("userId", "eventId", "choiceId", side, price, quantity, "remainingQuantity", "idempotencyKey", "createdAt")
   VALUES (actor_id, event_id, choice_id, order_side, limit_price, order_quantity, order_quantity, request_key, accepted)
   RETURNING * INTO incoming;
 WHILE incoming."remainingQuantity" > 0 LOOP
   SELECT * INTO maker FROM "Order"
     WHERE "choiceId" = choice_id AND side <> order_side AND "userId"<>actor_id AND status IN ('OPEN','PARTIALLY_FILLED')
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