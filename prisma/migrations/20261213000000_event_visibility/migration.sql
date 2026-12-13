ALTER TABLE "Event"
  ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "hidden_requires_settlement"
    CHECK (NOT "hidden" OR "settledAt" IS NOT NULL);