-- kos:tx-group drop-legacy
-- The old model goes (SCHEMA §12): the booking tables, the legacy payment and payout tables,
-- pricing tiers, blockings, marketing contacts and 0087's helper tables, the columns the new
-- model replaced, and the enums only those used.
--
-- First it refuses if a user's Stripe customer id is on no customer row. 0087 copied the ids
-- of the accounts it made customers from and of the latest legacy payments, so any other one
-- would go with user.stripe_customer_id and leave no trace.
DO $$
DECLARE
  missing text[];
BEGIN
  SELECT array_agg(u.id::text ORDER BY u.id) INTO missing
  FROM "user" u
  WHERE nullif(btrim(u.stripe_customer_id), '') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM customer c WHERE c.stripe_customer_id = btrim(u.stripe_customer_id));
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION '0088: % user(s) have a Stripe customer id that no customer row has: %',
      cardinality(missing), array_to_string(missing[1:20], ', ')
      USING HINT = 'Put each id on its customer, or clear it on the user, then run 0088 again.';
  END IF;
END $$;
--> statement-breakpoint
-- The two columns that still point at booking go first, and their foreign keys with them. The
-- tables then drop without CASCADE: anything else that depends on them, such as a view or a
-- foreign key made outside the migrations, stops the run instead of quietly going too.
ALTER TABLE "review" DROP COLUMN "booking_id";
--> statement-breakpoint
ALTER TABLE "inbound_email" DROP COLUMN "deal_id";
--> statement-breakpoint
DROP TABLE "booking_crew", "booking_expense_line", "booking_event", "booking_status_history", "booking_ops",
  "booking_pricing", "legacy_owner_payout", "legacy_payment", "booking", "booking_group", "boat_pricing_tier",
  "boat_blocking", "marketing_contact", "rebuild_booking_map", "rebuild_payment_map", "rebuild_log";
--> statement-breakpoint
ALTER TABLE "boat" DROP COLUMN "deposit_amount", DROP COLUMN "cleaning_fee", DROP COLUMN "currency",
  DROP COLUMN "timezone", DROP COLUMN "advance_booking_days";
--> statement-breakpoint
ALTER TABLE "app_setting" DROP COLUMN "service_fee_fixed_cents";
--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "marketing_emails_enabled", DROP COLUMN "stripe_customer_id";
--> statement-breakpoint
DROP TYPE "BookingType", "BookingStatus", "BookingSource", "BookingExpenseCategory", "BookingExpenseLineSource",
  "PaymentStatus", "PaymentType", "PaymentMethodType", "PayableType", "BlockingType", "OwnerPayoutStatus", "timezone";
