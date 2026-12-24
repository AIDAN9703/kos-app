CREATE TABLE "marketing"."social_post" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"channels" text[] NOT NULL,
	"day" date NOT NULL,
	"minutes" integer,
	"caption" text DEFAULT '' NOT NULL,
	"image_url" text,
	"campaign_id" uuid,
	"published_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_post_title" CHECK (btrim("marketing"."social_post"."title") <> ''),
	CONSTRAINT "social_post_channels" CHECK (cardinality("marketing"."social_post"."channels") > 0
    AND "marketing"."social_post"."channels" <@ ARRAY['INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'YOUTUBE']::text[]),
	CONSTRAINT "social_post_minutes" CHECK ("marketing"."social_post"."minutes" IS NULL OR "marketing"."social_post"."minutes" BETWEEN 0 AND 1439)
);
--> statement-breakpoint
ALTER TABLE "marketing"."social_post" ADD CONSTRAINT "social_post_campaign_id_marketing_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaign"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing"."social_post" ADD CONSTRAINT "social_post_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_post_day_idx" ON "marketing"."social_post" USING btree ("day");--> statement-breakpoint
CREATE INDEX "social_post_campaign_idx" ON "marketing"."social_post" USING btree ("campaign_id") WHERE "marketing"."social_post"."campaign_id" IS NOT NULL;