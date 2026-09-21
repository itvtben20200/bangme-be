-- CreateTable
CREATE TABLE "PlatformSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "platformFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 20,
    "processingFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 2.9,
    "minPayoutUsd" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "maxPostSizeMb" INTEGER NOT NULL DEFAULT 500,
    "maxAvatarSizeMb" INTEGER NOT NULL DEFAULT 5,
    "maxBioLength" INTEGER NOT NULL DEFAULT 500,
    "supportEmail" TEXT NOT NULL DEFAULT 'support@bangme.app',
    "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
    "registrationsOpen" BOOLEAN NOT NULL DEFAULT true,
    "creatorApplyOpen" BOOLEAN NOT NULL DEFAULT true,
    "liveEnabled" BOOLEAN NOT NULL DEFAULT true,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSettings_pkey" PRIMARY KEY ("id")
);
