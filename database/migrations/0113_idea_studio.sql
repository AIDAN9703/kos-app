CREATE TABLE "marketing"."social_post_share" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"buffer_channel_id" text NOT NULL,
	"status" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"buffer_post_id" text,
	"error" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_post_share_buffer_key" UNIQUE("buffer_post_id"),
	CONSTRAINT "social_post_share_channel_key" UNIQUE("post_id","channel"),
	CONSTRAINT "social_post_share_channel" CHECK ("marketing"."social_post_share"."channel" IN ('INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'YOUTUBE')),
	CONSTRAINT "social_post_share_status" CHECK ("marketing"."social_post_share"."status" IN ('SENDING', 'SCHEDULED', 'NEEDS_APPROVAL', 'PUBLISHED', 'FAILED', 'UNKNOWN')),
	CONSTRAINT "social_post_share_scheduled" CHECK ("marketing"."social_post_share"."status" NOT IN ('SCHEDULED', 'NEEDS_APPROVAL', 'PUBLISHED')
    OR "marketing"."social_post_share"."buffer_post_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "marketing"."idea" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"content" jsonb NOT NULL,
	"topic" text DEFAULT '' NOT NULL,
	"saved_at" timestamp with time zone,
	"campaign_id" uuid,
	"social_post_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idea_kind" CHECK ("marketing"."idea"."kind" IN ('POST', 'EMAIL')),
	CONSTRAINT "idea_position" CHECK ("marketing"."idea"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ai_use" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"feature" text NOT NULL,
	"model" text NOT NULL,
	"outcome" text DEFAULT 'STARTED' NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "ai_use_feature" CHECK ("ai_use"."feature" IN ('STUDIO', 'AGENT')),
	CONSTRAINT "ai_use_outcome" CHECK ("ai_use"."outcome" IN ('STARTED', 'OK', 'REFUSED', 'CUT_OFF', 'UNUSABLE', 'TIMED_OUT', 'BUSY', 'FAILED')),
	CONSTRAINT "ai_use_tokens" CHECK ("ai_use"."input_tokens" >= 0 AND "ai_use"."output_tokens" >= 0 AND "ai_use"."cached_tokens" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "brand_voice" jsonb;--> statement-breakpoint
ALTER TABLE "marketing"."social_post" ADD COLUMN "format" text;--> statement-breakpoint
ALTER TABLE "marketing"."social_post" ADD COLUMN "visual" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "marketing"."social_post_share" ADD CONSTRAINT "social_post_share_post_id_social_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "marketing"."social_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing"."social_post_share" ADD CONSTRAINT "social_post_share_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing"."idea" ADD CONSTRAINT "idea_campaign_id_marketing_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaign"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing"."idea" ADD CONSTRAINT "idea_social_post_id_social_post_id_fk" FOREIGN KEY ("social_post_id") REFERENCES "marketing"."social_post"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing"."idea" ADD CONSTRAINT "idea_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_use" ADD CONSTRAINT "ai_use_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_post_share_open_idx" ON "marketing"."social_post_share" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "idea_owner_idx" ON "marketing"."idea" USING btree ("created_by_user_id","created_at");--> statement-breakpoint
CREATE INDEX "idea_saved_idx" ON "marketing"."idea" USING btree ("saved_at") WHERE "marketing"."idea"."saved_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idea_campaign_idx" ON "marketing"."idea" USING btree ("campaign_id") WHERE "marketing"."idea"."campaign_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idea_post_idx" ON "marketing"."idea" USING btree ("social_post_id") WHERE "marketing"."idea"."social_post_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ai_use_created_idx" ON "ai_use" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_use_user_idx" ON "ai_use" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "marketing"."social_post" ADD CONSTRAINT "social_post_format" CHECK ("marketing"."social_post"."format" IS NULL
    OR "marketing"."social_post"."format" IN ('PHOTO', 'CAROUSEL', 'REEL'));