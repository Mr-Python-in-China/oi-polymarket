BEGIN;
CREATE TYPE "ChoiceRole" AS ENUM ('NORMAL','HIGH','LOW','YES','NO');
ALTER TABLE "Choice" ADD COLUMN role "ChoiceRole" NOT NULL DEFAULT 'NORMAL';

-- Backfill only the labels emitted by the existing creator. Unknown or
-- ambiguous legacy pairs fail validation, never guess the direction of money.
UPDATE "Choice" c SET role=CASE
 WHEN e."valueMin" IS NOT NULL AND c.title='看高' THEN 'HIGH'::"ChoiceRole"
 WHEN e."valueMin" IS NOT NULL AND c.title='看低' THEN 'LOW'::"ChoiceRole"
 WHEN e."seriesId" IS NOT NULL AND c.title='是' THEN 'YES'::"ChoiceRole"
 WHEN e."seriesId" IS NOT NULL AND c.title='否' THEN 'NO'::"ChoiceRole"
 ELSE 'NORMAL'::"ChoiceRole" END
 FROM "Event" e WHERE e.id=c."eventId" AND (e."seriesId" IS NOT NULL OR e."valueMin" IS NOT NULL);
DO $$
BEGIN
 IF EXISTS (SELECT FROM "Event" e JOIN "Choice" c ON c."eventId"=e.id
   WHERE e."valueResult" IS NOT NULL AND c.role='HIGH'
     AND c.id<>(SELECT min(id) FROM "Choice" WHERE "eventId"=e.id))
 THEN RAISE EXCEPTION 'Review historic numeric payouts before assigning roles'; END IF;
END $$;
CREATE UNIQUE INDEX "Choice_one_per_role" ON "Choice"("eventId",role) WHERE role<>'NORMAL';
CREATE UNIQUE INDEX "Event_series_subject" ON "Event"("seriesId",btrim(subject)) WHERE "seriesId" IS NOT NULL;
ALTER TABLE "Event" ADD CONSTRAINT series_nonempty CHECK ("seriesId" IS NULL OR
 (length(btrim(subject))>0 AND length(btrim("seriesTitle"))>0 AND length(btrim("seriesId"))>0));

-- Deferral permits the creator to insert the parent and its two legs in
-- one transaction. Check the final group on edits, including NULL exam times.
CREATE FUNCTION verify_market_shape(eid BIGINT, check_schedule BOOLEAN DEFAULT true) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e "Event"%ROWTYPE; roles "ChoiceRole"[];
BEGIN
 SELECT * INTO e FROM "Event" WHERE id=eid;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT array_agg(role ORDER BY role) INTO roles FROM "Choice" WHERE "eventId"=eid;
 IF e."valueMin" IS NOT NULL THEN
   IF roles IS DISTINCT FROM ARRAY['HIGH','LOW']::"ChoiceRole"[] THEN
     RAISE EXCEPTION 'Expected HIGH and LOW for market %',eid; END IF;
 ELSIF e."seriesId" IS NOT NULL THEN
   IF roles IS DISTINCT FROM ARRAY['YES','NO']::"ChoiceRole"[] THEN
     RAISE EXCEPTION 'Expected YES and NO for market %',eid; END IF;
   IF NOT check_schedule THEN RETURN; END IF;
   PERFORM pg_advisory_xact_lock(9212027,hashtext(e."seriesId"));
   IF EXISTS (SELECT FROM "Event" peer WHERE peer."seriesId"=e."seriesId" AND
      (peer."lockAt"<>e."lockAt" OR peer."examAt" IS DISTINCT FROM e."examAt"
       OR peer."seriesTitle"<>e."seriesTitle")) THEN
     RAISE EXCEPTION 'Conflicting series schedule or title'; END IF;
 ELSIF EXISTS (SELECT FROM "Choice" WHERE "eventId"=eid AND role<>'NORMAL') THEN
   RAISE EXCEPTION 'Unexpected role for ordinary market';
 END IF;
END $$;
SELECT verify_market_shape(id) FROM "Event" WHERE "valueMin" IS NOT NULL OR "seriesId" IS NOT NULL;
CREATE FUNCTION check_event_shape() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM verify_market_shape(NEW.id);
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER valid_event AFTER INSERT OR UPDATE OF "valueMin","valueMax","seriesId","seriesTitle","lockAt","examAt"
 ON "Event" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_event_shape();

CREATE FUNCTION check_choice_shape() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.role<>NEW.role OR OLD."eventId"<>NEW."eventId") THEN
   RAISE EXCEPTION 'Choice role and parent are immutable';
 END IF;
 PERFORM verify_market_shape(COALESCE(NEW."eventId",OLD."eventId"));
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER valid_legs AFTER INSERT OR DELETE OR UPDATE OF "eventId",role ON "Choice"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_choice_shape();

-- Check even if an importer both creates a market and places an order before
-- its deferred constraints run. Only two-leg contracts need this extra check.
CREATE FUNCTION guard_market_trade() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT FROM "Event" WHERE id=NEW."eventId" AND ("seriesId" IS NOT NULL OR "valueMin" IS NOT NULL)) THEN
   PERFORM verify_market_shape(NEW."eventId",false);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER require_market_shape BEFORE INSERT ON "Order" FOR EACH ROW EXECUTE FUNCTION guard_market_trade();

CREATE FUNCTION high_payout(actual INTEGER, lower_bound INTEGER, upper_bound INTEGER)
RETURNS BIGINT LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT ((actual-lower_bound)*1000::bigint+(upper_bound-lower_bound)/2)/(upper_bound-lower_bound)
$$;
CREATE FUNCTION record_numeric_profit(eid BIGINT) RETURNS void LANGUAGE sql AS $$
 SELECT record_profit(e.id,jsonb_object_agg(c.id,
   CASE WHEN c.role='HIGH' THEN high_payout(e."valueResult",e."valueMin",e."valueMax")
   ELSE 1000-high_payout(e."valueResult",e."valueMin",e."valueMax") END))
 FROM "Event" e JOIN "Choice" c ON c."eventId"=e.id
 WHERE e.id=eid AND e."valueResult" IS NOT NULL GROUP BY e.id
$$;
SELECT record_numeric_profit(id) FROM "Event" WHERE "valueResult" IS NOT NULL;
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
 IF e."lockAt">timezone('UTC',clock_timestamp()) THEN RAISE EXCEPTION 'Still open'; END IF;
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
COMMIT;
