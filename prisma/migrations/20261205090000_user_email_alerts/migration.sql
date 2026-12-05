-- Guest alert emails are opt-in: off for everyone until they turn them on in Settings.
ALTER TABLE "users" ADD COLUMN "email_alerts" BOOLEAN NOT NULL DEFAULT false;
