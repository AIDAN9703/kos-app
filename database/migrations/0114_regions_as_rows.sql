ALTER TABLE "region" DROP CONSTRAINT "region_id_valid";--> statement-breakpoint
ALTER TABLE "region" ADD COLUMN "season_from" smallint;--> statement-breakpoint
ALTER TABLE "region" ADD COLUMN "season_to" smallint;--> statement-breakpoint
CREATE UNIQUE INDEX "region_name_idx" ON "region" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "region" ADD CONSTRAINT "region_id_slug" CHECK ("region"."id" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');--> statement-breakpoint
ALTER TABLE "region" ADD CONSTRAINT "region_name_set" CHECK (btrim("region"."name") <> '');--> statement-breakpoint
ALTER TABLE "region" ADD CONSTRAINT "region_season_months" CHECK (num_nonnulls("region"."season_from", "region"."season_to") IN (0, 2)
    AND "region"."season_from" BETWEEN 1 AND 12 AND "region"."season_to" BETWEEN 1 AND 12);--> statement-breakpoint
-- When boats go out, as Idea Studio had it written in its code. Miami stays empty: all year.
UPDATE "region" SET "season_from" = 5, "season_to" = 9 WHERE "id" = 'chicago';--> statement-breakpoint
UPDATE "region" SET "season_from" = 5, "season_to" = 10 WHERE "id" IN ('connecticut', 'greece');--> statement-breakpoint
-- The places KOS has boats in and couldn't file them under. Off until the code that takes any
-- region is live: the one before it breaks on List your boat for a region it doesn't know.
INSERT INTO "region" ("id", "name", "timezone", "is_active", "sort_order", "season_from", "season_to") VALUES
  ('hamptons', 'Hamptons', 'America/New_York', false, 5, 5, 10),
  ('bahamas', 'Bahamas', 'America/Nassau', false, 6, NULL, NULL),
  ('dominican-republic', 'Dominican Republic', 'America/Santo_Domingo', false, 7, NULL, NULL)
ON CONFLICT DO NOTHING;
