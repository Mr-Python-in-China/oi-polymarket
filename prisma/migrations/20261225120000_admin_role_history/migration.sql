ALTER TABLE "AdminGrant" DROP CONSTRAINT "AdminGrant_pkey";
ALTER TABLE "AdminGrant" ADD COLUMN "id" BIGSERIAL NOT NULL;
ALTER TABLE "AdminGrant" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'ADMIN';
ALTER TABLE "AdminGrant" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "AdminGrant" ADD CONSTRAINT "AdminGrant_pkey" PRIMARY KEY ("id");
DROP INDEX "AdminGrant_createdAt_targetId_idx";
CREATE INDEX "AdminGrant_createdAt_id_idx" ON "AdminGrant"("createdAt", "id");