ALTER TABLE "workspace_settings" ADD COLUMN "plan" text DEFAULT 'trial' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "subscription_status" text DEFAULT 'trialing' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "trial_ends_at" timestamp DEFAULT now() + interval '14 days';--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "stripe_subscription_id" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "subscription_current_period_end" timestamp;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "subscription_updated_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_settings_stripe_customer_id_uidx" ON "workspace_settings" USING btree ("stripe_customer_id") WHERE "workspace_settings"."stripe_customer_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_settings_stripe_subscription_id_uidx" ON "workspace_settings" USING btree ("stripe_subscription_id") WHERE "workspace_settings"."stripe_subscription_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_plan_chk" CHECK ("workspace_settings"."plan" IN ('trial', 'studio'));--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_subscription_status_chk" CHECK ("workspace_settings"."subscription_status" IN ('none', 'trialing', 'active', 'past_due', 'canceled'));