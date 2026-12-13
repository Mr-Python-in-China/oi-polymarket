BEGIN;
-- Bounds and result use integer hundredths. Bull and bear claims share
-- the same 1000-gold reserve; rounding is applied to the high leg only.
ALTER TABLE "Event" DROP CONSTRAINT resolution_pair,
 ADD COLUMN "valueMin" INTEGER,
 ADD COLUMN "valueMax" INTEGER,
 ADD COLUMN "valueUnit" TEXT,
 ADD COLUMN "valueResult" INTEGER,
 ADD COLUMN "seriesId" TEXT,
 ADD COLUMN "seriesTitle" TEXT,
 ADD COLUMN "subject" TEXT,
 ADD CONSTRAINT market_bounds CHECK (
  num_nonnulls("valueMin","valueMax","valueUnit")=0 OR (
   num_nonnulls("valueMin","valueMax","valueUnit")=3 AND
   "valueMin" >= -100000000 AND "valueMax" <= 100000000 AND "valueMin"<"valueMax" AND
   length(trim("valueUnit")) BETWEEN 1 AND 8 AND "winnerId" IS NULL AND "seriesId" IS NULL)),
 ADD CONSTRAINT grouped_questions CHECK (num_nonnulls("seriesId","seriesTitle","subject") IN (0,3)),
 ADD CONSTRAINT valid_number CHECK ("valueResult" IS NULL OR ("valueMin" IS NOT NULL AND "valueResult" BETWEEN "valueMin" AND "valueMax")),
 ADD CONSTRAINT resolution_pair CHECK (num_nonnulls("winnerId","valueResult")=CASE WHEN "settledAt" IS NULL THEN 0 ELSE 1 END);
CREATE INDEX "Event_seriesId_idx" ON "Event"("seriesId");

CREATE OR REPLACE FUNCTION settle_event(actor BIGINT,eid BIGINT,winner BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE e "Event"%ROWTYPE; o RECORD;
BEGIN
 PERFORM pg_advisory_xact_lock(9212026);
 IF NOT EXISTS (SELECT 1 FROM "User" WHERE id=actor AND role='ADMIN') THEN RAISE EXCEPTION 'Permission denied'; END IF;
 SELECT * INTO e FROM "Event" WHERE id=eid FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM "Choice" WHERE id=winner AND "eventId"=eid) THEN RAISE EXCEPTION 'Invalid winner'; END IF;
 IF e."valueMin" IS NOT NULL THEN RAISE EXCEPTION 'Expected numeric settlement'; END IF;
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

CREATE FUNCTION settle_numeric(actor BIGINT, eid BIGINT, actual INTEGER)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE e "Event"%ROWTYPE; o RECORD; legs BIGINT[]; high_pay BIGINT; span BIGINT;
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
 SELECT array_agg(id ORDER BY id) INTO legs FROM "Choice" WHERE "eventId"=eid;
 IF cardinality(legs) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Expected two legs'; END IF;
 FOR o IN SELECT * FROM "Order" WHERE "eventId"=eid AND status IN ('OPEN','PARTIALLY_FILLED') LOOP
   PERFORM cancel_order(o."userId",o.id);
 END LOOP;
 span:=e."valueMax"-e."valueMin";
 high_pay:=((actual-e."valueMin")*1000::bigint+span/2)/span;
 WITH payouts AS (
   SELECT "userId",sum(quantity*CASE WHEN "choiceId"=legs[1] THEN high_pay ELSE 1000-high_pay END)::bigint AS paid
   FROM "Position" WHERE "choiceId"=ANY(legs) GROUP BY "userId"
 )
 UPDATE "User" u SET money=u.money+p.paid FROM payouts p WHERE u.id=p."userId";
 DELETE FROM "Position" WHERE "choiceId"=ANY(legs);
 UPDATE "Event" SET "valueResult"=actual,"settledAt"=timezone('UTC',clock_timestamp()) WHERE id=eid;
END $$;
COMMIT;
