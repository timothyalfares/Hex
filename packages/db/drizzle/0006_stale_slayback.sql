ALTER TABLE "invoice" ADD COLUMN "issuer_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "legal_name" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "tax_id_label" text DEFAULT 'ABN' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "tax_id" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "address_line1" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "address_line2" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "region" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "postal_code" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "bank_details" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "invoice_footer" text;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "payment_terms_days" integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_payment_terms_chk" CHECK ("workspace_settings"."payment_terms_days" BETWEEN 0 AND 365);