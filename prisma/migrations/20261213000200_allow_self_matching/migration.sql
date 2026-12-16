BEGIN;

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