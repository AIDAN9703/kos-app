-- kos:tx-group rebuild
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "busy_time" ADD CONSTRAINT "busy_time_no_overlap"
  EXCLUDE USING gist ("boat_id" WITH =, tstzrange("starts_at", "busy_until", '[)') WITH &&);
--> statement-breakpoint
INSERT INTO "region" ("id", "name", "timezone", "currency", "sort_order") VALUES
  ('miami', 'Miami', 'America/New_York', 'USD', 1),
  ('chicago', 'Chicago', 'America/Chicago', 'USD', 2),
  ('connecticut', 'Connecticut', 'America/New_York', 'USD', 3),
  ('greece', 'Greece', 'Europe/Athens', 'USD', 4)        -- euros later (Luke #9)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "app_setting" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;   -- the row may never have been saved
--> statement-breakpoint
UPDATE "app_setting" SET "service_fee_fixed_cents" = 0 WHERE "id" = 1;      -- the flat 3.99% (rule 4)
