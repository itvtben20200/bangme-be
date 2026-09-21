/*
  Warnings:

  - The values [CRYPTO] on the enum `PayoutMethod` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "PayoutMethod_new" AS ENUM ('PAYPAL', 'BANK_TRANSFER');
ALTER TABLE "CreatorProfile" ALTER COLUMN "preferredPayoutMethod" DROP DEFAULT;
ALTER TABLE "Payout" ALTER COLUMN "method" DROP DEFAULT;
ALTER TABLE "CreatorProfile" ALTER COLUMN "preferredPayoutMethod" TYPE "PayoutMethod_new" USING ("preferredPayoutMethod"::text::"PayoutMethod_new");
ALTER TABLE "Payout" ALTER COLUMN "method" TYPE "PayoutMethod_new" USING ("method"::text::"PayoutMethod_new");
ALTER TYPE "PayoutMethod" RENAME TO "PayoutMethod_old";
ALTER TYPE "PayoutMethod_new" RENAME TO "PayoutMethod";
DROP TYPE "PayoutMethod_old";
ALTER TABLE "CreatorProfile" ALTER COLUMN "preferredPayoutMethod" SET DEFAULT 'PAYPAL';
ALTER TABLE "Payout" ALTER COLUMN "method" SET DEFAULT 'PAYPAL';
COMMIT;
