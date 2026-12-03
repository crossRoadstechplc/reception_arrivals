-- VIP guests: reception gives special treatment and doesn't ask for ID.
ALTER TABLE "guests" ADD COLUMN "is_vip" BOOLEAN NOT NULL DEFAULT false;
