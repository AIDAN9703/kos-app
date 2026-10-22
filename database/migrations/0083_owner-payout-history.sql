-- Every trip that was over by 2026-10-21 was paid outside the app (Aidan confirmed
-- that day). Record
-- each owner's pay as a PAID payout row "paid outside the app", dated at the
-- trip's end (rule 11.3), so no old trip shows as owed and the daily run never
-- sends it. Only what isn't already paid, held in the owner's Stripe account or
-- on its way there is recorded (the payout code's "uncovered" sum), so held
-- money is still released by the daily run. Trips the daily run pays (the owner
-- is on direct deposit and the trip ended after they turned it on, as autoPaid
-- in the payout code) are left to it. Then booking_ops.sent_to_owner_cents
-- follows the ledger, as syncSentToOwner keeps it.
-- Safe to run twice: a trip with nothing uncovered gets no row. One statement,
-- so it applies completely or not at all. It needs 0082's OUTSIDE_APP committed
-- first (the migration runner commits each statement on its own).
DO $migration$
BEGIN
  INSERT INTO "owner_payout" ("owner_account_id", "booking_id", "amount_cents", "currency", "method", "status", "reference", "paid_at")
  SELECT b."owner_account_id", b."id", owed."cents" - sent."cents", coalesce(p."currency", 'USD'),
    'OUTSIDE_APP'::"OwnerPayoutMethod", 'PAID'::"OwnerPayoutStatus", 'Paid before the app tracked payouts',
    coalesce(b."end_datetime", b."start_datetime")
  FROM "booking" b
  JOIN (
    SELECT "booking_id", sum("amount_cents") AS "cents"
    FROM "booking_expense_line"
    WHERE "category" = 'OWNER_PAYOUT'
    GROUP BY "booking_id"
  ) owed ON owed."booking_id" = b."id"
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(op."amount_cents" - op."reversed_cents") FILTER (WHERE op."status" = 'PAID'
          OR (op."status" = 'HELD' AND op."owner_account_id" = b."owner_account_id")), 0)
      + coalesce(sum(op."amount_cents") FILTER (WHERE op."status" = 'PENDING'
          AND op."owner_account_id" = b."owner_account_id"), 0) AS "cents"
    FROM "owner_payout" op
    WHERE op."booking_id" = b."id"
  ) sent
  JOIN "owner_account" oa ON oa."id" = b."owner_account_id"
  LEFT JOIN "booking_pricing" p ON p."booking_id" = b."id"
  WHERE b."booking_status" IN ('BOOKED', 'COMPLETED')
    AND b."owner_account_id" IS NOT NULL
    -- Trips that ended later (or haven't ended yet) stay owed until the team
    -- records how they were paid.
    AND coalesce(b."end_datetime", b."start_datetime") < least('2026-10-22T04:00:00Z'::timestamptz, now())
    -- Not a trip the daily run pays (a null method isn't direct deposit).
    AND (oa."payout_method" IS DISTINCT FROM 'STRIPE' OR oa."direct_deposit_since" IS NULL
      OR coalesce(b."end_datetime", b."start_datetime") < oa."direct_deposit_since")
    AND owed."cents" > sent."cents";

  INSERT INTO "booking_ops" ("booking_id", "sent_to_owner_cents")
  SELECT op."booking_id", coalesce(sum(op."amount_cents" - op."reversed_cents") FILTER (WHERE op."status" = 'PAID'), 0)
  FROM "owner_payout" op
  WHERE op."booking_id" IN (SELECT "booking_id" FROM "owner_payout" WHERE "method" = 'OUTSIDE_APP')
  GROUP BY op."booking_id"
  ON CONFLICT ("booking_id") DO UPDATE
  SET "sent_to_owner_cents" = excluded."sent_to_owner_cents", "updated_at" = now();
END
$migration$;
