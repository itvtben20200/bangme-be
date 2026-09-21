-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "paymentMethod" TEXT NOT NULL DEFAULT 'stripe';
