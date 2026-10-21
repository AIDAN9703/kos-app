ALTER TABLE "owner_account" ADD COLUMN "direct_deposit_since" timestamp with time zone;--> statement-breakpoint
-- Owners already on direct deposit start from today: the daily run never sends KOS's money for charters that ended before.
UPDATE "owner_account" SET "direct_deposit_since" = now() WHERE "payout_method" = 'STRIPE';
