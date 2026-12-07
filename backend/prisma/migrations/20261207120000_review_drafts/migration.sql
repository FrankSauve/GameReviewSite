-- AlterTable
ALTER TABLE "Review" ADD COLUMN "publishedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Review" ALTER COLUMN "rating" DROP NOT NULL;

-- Every review written before drafts existed went out when it was written.
UPDATE "Review" SET "publishedAt" = "createdAt";

-- A draft may be unscored; a published review never is.
ALTER TABLE "Review" ADD CONSTRAINT "Review_published_has_rating"
    CHECK ("publishedAt" IS NULL OR "rating" IS NOT NULL);

-- CreateIndex
CREATE INDEX "Review_publishedAt_idx" ON "Review"("publishedAt");
