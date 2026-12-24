ALTER TABLE "customer" ADD COLUMN "marketing_sms_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "marketing_sms_consent_source" text;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "marketing_sms_consent_phone" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketing_campaign" ADD COLUMN "text_body" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "marketing_campaign" ADD COLUMN "text_recipient_count" integer;--> statement-breakpoint
ALTER TABLE "marketing_campaign" ADD COLUMN "text_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketing_campaign" ADD COLUMN "text_finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_message" ADD COLUMN "by_text" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_campaign_id_marketing_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaign"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "message_campaign_customer_idx" ON "message" USING btree ("campaign_id","customer_id") WHERE "message"."campaign_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_marketing_sms_consent_set" CHECK (num_nonnulls("customer"."marketing_sms_consent_at", "customer"."marketing_sms_consent_source", "customer"."marketing_sms_consent_phone") IN (0, 3));--> statement-breakpoint
ALTER TABLE "marketing_campaign" ADD CONSTRAINT "marketing_campaign_text_finished_after_due" CHECK ("marketing_campaign"."text_finished_at" IS NULL OR "marketing_campaign"."text_due_at" IS NOT NULL);