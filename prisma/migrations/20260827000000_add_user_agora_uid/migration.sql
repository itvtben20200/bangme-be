CREATE SEQUENCE "User_agoraUid_seq";

ALTER TABLE "User"
ADD COLUMN "agoraUid" INTEGER NOT NULL DEFAULT nextval('"User_agoraUid_seq"');

ALTER SEQUENCE "User_agoraUid_seq" OWNED BY "User"."agoraUid";

SELECT setval('"User_agoraUid_seq"', COALESCE((SELECT MAX("agoraUid") FROM "User"), 1), true);

CREATE UNIQUE INDEX "User_agoraUid_key" ON "User"("agoraUid");