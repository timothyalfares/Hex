CREATE TABLE "workspace_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"default_currency" text DEFAULT 'USD' NOT NULL,
	"brand_color" text DEFAULT '#0f172a' NOT NULL,
	"invoice_prefix" text DEFAULT 'INV' NOT NULL,
	"default_tax_rate_bps" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_settings_organization_id_unique" UNIQUE("organization_id"),
	CONSTRAINT "workspace_settings_currency_chk" CHECK ("workspace_settings"."default_currency" IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')),
	CONSTRAINT "workspace_settings_brand_color_chk" CHECK ("workspace_settings"."brand_color" ~ '^#[0-9a-fA-F]{6}$'),
	CONSTRAINT "workspace_settings_invoice_prefix_chk" CHECK ("workspace_settings"."invoice_prefix" ~ '^[A-Z0-9-]{1,12}$'),
	CONSTRAINT "workspace_settings_tax_rate_bps_chk" CHECK ("workspace_settings"."default_tax_rate_bps" >= 0 AND "workspace_settings"."default_tax_rate_bps" <= 10000)
);
--> statement-breakpoint
DROP INDEX "client_org_email_idx";--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "member_org_user_uidx" ON "member" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "member_user_idx" ON "member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "client_org_email_uidx" ON "client" USING btree ("organization_id","email");--> statement-breakpoint
ALTER TABLE "client" ADD CONSTRAINT "client_email_normalized_chk" CHECK ("client"."email" = lower(btrim("client"."email")) AND length("client"."email") > 0);