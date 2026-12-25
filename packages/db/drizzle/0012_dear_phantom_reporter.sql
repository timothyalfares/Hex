ALTER TABLE "workspace_settings" ADD COLUMN "stripe_connect_account_id" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "stripe_connect_status" text DEFAULT 'not_connected' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "stripe_connect_charges_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "stripe_connect_payouts_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "stripe_connect_updated_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_settings_stripe_connect_account_id_uidx" ON "workspace_settings" USING btree ("stripe_connect_account_id") WHERE "workspace_settings"."stripe_connect_account_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_connect_status_chk" CHECK ("workspace_settings"."stripe_connect_status" IN ('not_connected', 'pending', 'active', 'restricted'));