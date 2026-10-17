ALTER TABLE "booking" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "confirmed_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_confirmed_by_user_id_user_id_fk" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Bookings already booked got their confirmation email under the old flow.
UPDATE "booking" SET "confirmed_at" = "updated_at" WHERE "booking_status" IN ('BOOKED', 'COMPLETED') AND "confirmed_at" IS NULL;