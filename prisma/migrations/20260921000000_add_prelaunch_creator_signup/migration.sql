CREATE TABLE "PrelaunchCreatorSignup" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "passwordSalt" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'for-creators',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrelaunchCreatorSignup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrelaunchCreatorSignup_email_key" ON "PrelaunchCreatorSignup"("email");
CREATE INDEX "PrelaunchCreatorSignup_username_idx" ON "PrelaunchCreatorSignup"("username");
CREATE INDEX "PrelaunchCreatorSignup_createdAt_idx" ON "PrelaunchCreatorSignup"("createdAt" DESC);
CREATE INDEX "PrelaunchCreatorSignup_status_createdAt_idx" ON "PrelaunchCreatorSignup"("status", "createdAt" DESC);