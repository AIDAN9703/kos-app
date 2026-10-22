-- Every trip that's over was sailed and paid (confirmed 2026-10-21). Mark each one complete, with a history row.
INSERT INTO "booking_status_history" ("booking_id", "from_status", "to_status", "reason")
SELECT "id", 'BOOKED', 'COMPLETED', 'Trip is over (marked complete in bulk, migration 0081)'
FROM "booking"
WHERE "booking_status" = 'BOOKED' AND coalesce("end_datetime", "start_datetime") < now();
--> statement-breakpoint
UPDATE "booking" SET "booking_status" = 'COMPLETED', "updated_at" = now()
WHERE "booking_status" = 'BOOKED' AND coalesce("end_datetime", "start_datetime") < now();
--> statement-breakpoint
-- Owners of charters before payout tracking started (PAYOUTS_TRACKED_FROM in owner-accounts.constants.ts)
-- were paid outside the app: record them as paid, so the owner portal and admin don't show them as owed.
INSERT INTO "booking_ops" ("booking_id", "sent_to_owner_cents")
SELECT b."id", sum(l."amount_cents")
FROM "booking" b
JOIN "booking_expense_line" l ON l."booking_id" = b."id" AND l."category" = 'OWNER_PAYOUT'
WHERE b."booking_status" = 'COMPLETED'
  AND coalesce(b."end_datetime", b."start_datetime") < '2026-10-22T04:00:00Z'::timestamptz
GROUP BY b."id"
ON CONFLICT ("booking_id") DO UPDATE
SET "sent_to_owner_cents" = greatest(coalesce("booking_ops"."sent_to_owner_cents", 0), excluded."sent_to_owner_cents"),
    "updated_at" = now();
