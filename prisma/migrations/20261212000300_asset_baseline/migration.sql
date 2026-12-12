BEGIN;
ALTER TABLE "User" ADD COLUMN "initialMoney" BIGINT CHECK ("initialMoney" >= 0);

-- A previously active wallet cannot be treated as its own opening balance.
-- Keep the return unknown if any collateral or trading could have changed it.
UPDATE "User" u SET "initialMoney" = u.money
WHERE NOT EXISTS (SELECT 1 FROM "MarketRequest" r WHERE r."userId" = u.id)
  AND NOT EXISTS (SELECT 1 FROM "Order" o WHERE o."userId" = u.id AND o.backed)
  AND NOT EXISTS (SELECT 1 FROM "Position" p WHERE p."userId" = u.id);
COMMIT;
