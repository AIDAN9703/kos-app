ALTER TYPE "public"."OwnerPayoutStatus" ADD VALUE 'HELD';--> statement-breakpoint
ALTER TYPE "public"."OwnerPayoutStatus" ADD VALUE 'REVERSED';--> statement-breakpoint
ALTER TABLE "owner_payout" ADD COLUMN "payment_id" uuid;--> statement-breakpoint
ALTER TABLE "owner_payout" ADD COLUMN "reversed_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "owner_payout" ADD COLUMN "stripe_payout_id" text;--> statement-breakpoint
ALTER TABLE "owner_payout" ADD CONSTRAINT "owner_payout_payment_id_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "owner_payout_payment_idx" ON "owner_payout" USING btree ("payment_id") WHERE "owner_payout"."payment_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "owner_payout" ADD CONSTRAINT "owner_payout_reversed_range" CHECK ("owner_payout"."reversed_cents" BETWEEN 0 AND "owner_payout"."amount_cents");