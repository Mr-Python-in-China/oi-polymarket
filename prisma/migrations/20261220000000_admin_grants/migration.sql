CREATE TABLE "AdminGrant" (
  "targetId" BIGINT PRIMARY KEY REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" BIGINT NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminGrant_distinct_users" CHECK ("targetId" <> "actorId")
);

CREATE INDEX "AdminGrant_createdAt_targetId_idx" ON "AdminGrant"("createdAt", "targetId");
