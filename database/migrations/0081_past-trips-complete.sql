-- Every trip that's over was sailed and paid (confirmed 2026-10-21). Mark each one complete, with a history row.
-- Their owners' pay is recorded in the payout ledger by 0083.
INSERT INTO "booking_status_history" ("booking_id", "from_status", "to_status", "reason")
SELECT "id", 'BOOKED', 'COMPLETED', 'Trip is over (marked complete in bulk, migration 0081)'
FROM "booking"
WHERE "booking_status" = 'BOOKED' AND coalesce("end_datetime", "start_datetime") < now();
--> statement-breakpoint
UPDATE "booking" SET "booking_status" = 'COMPLETED', "updated_at" = now()
WHERE "booking_status" = 'BOOKED' AND coalesce("end_datetime", "start_datetime") < now();
