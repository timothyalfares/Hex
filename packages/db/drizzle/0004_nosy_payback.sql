ALTER TABLE "invoice" DROP CONSTRAINT "invoice_organization_id_organization_id_fk";
--> statement-breakpoint
ALTER TABLE "payment" DROP CONSTRAINT "payment_organization_id_organization_id_fk";
--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "voided_at" timestamp;--> statement-breakpoint
ALTER TABLE "invoice_item" ADD COLUMN "source_type" text DEFAULT 'custom' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_item" ADD COLUMN "source_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_entry" ADD COLUMN "journal_group_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "change_order" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "milestone" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "next_invoice_seq" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_billed_invoice_id_invoice_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoice"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_billed_invoice_id_invoice_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoice"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_project_idx" ON "invoice" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "ledger_journal_group_idx" ON "ledger_entry" USING btree ("journal_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_provider_ref_uidx" ON "payment" USING btree ("provider","provider_ref") WHERE "payment"."provider_ref" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "change_order_billed_invoice_idx" ON "change_order" USING btree ("billed_invoice_id");--> statement-breakpoint
CREATE INDEX "milestone_billed_invoice_idx" ON "milestone" USING btree ("billed_invoice_id");--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_status_chk" CHECK ("invoice"."status" IN ('draft', 'sent', 'paid', 'overdue', 'void'));--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_currency_chk" CHECK ("invoice"."currency" IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD'));--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_tax_rate_bps_chk" CHECK ("invoice"."tax_rate_bps" BETWEEN 0 AND 10000);--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_amounts_non_negative_chk" CHECK ("invoice"."subtotal_minor" >= 0 AND "invoice"."tax_minor" >= 0 AND "invoice"."total_minor" >= 0);--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_total_sum_chk" CHECK ("invoice"."total_minor" = "invoice"."subtotal_minor" + "invoice"."tax_minor");--> statement-breakpoint
ALTER TABLE "invoice_item" ADD CONSTRAINT "invoice_item_source_type_chk" CHECK ("invoice_item"."source_type" IN ('milestone', 'change_order', 'custom'));--> statement-breakpoint
ALTER TABLE "invoice_item" ADD CONSTRAINT "invoice_item_quantity_positive_chk" CHECK ("invoice_item"."quantity" > 0);--> statement-breakpoint
ALTER TABLE "invoice_item" ADD CONSTRAINT "invoice_item_line_total_chk" CHECK ("invoice_item"."line_total_minor" = "invoice_item"."quantity" * "invoice_item"."unit_price_minor");--> statement-breakpoint
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_type_chk" CHECK ("ledger_entry"."entry_type" IN ('debit', 'credit'));--> statement-breakpoint
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_account_code_chk" CHECK ("ledger_entry"."account_code" IN ('accounts_receivable', 'cash', 'revenue', 'tax_payable'));--> statement-breakpoint
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_currency_chk" CHECK ("ledger_entry"."currency" IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD'));--> statement-breakpoint
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_amount_positive_chk" CHECK ("ledger_entry"."amount_minor" > 0);--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_status_chk" CHECK ("payment"."status" IN ('pending', 'succeeded', 'failed', 'refunded'));--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_currency_chk" CHECK ("payment"."currency" IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD'));--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_amount_positive_chk" CHECK ("payment"."amount_minor" > 0);--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_next_invoice_seq_chk" CHECK ("workspace_settings"."next_invoice_seq" >= 1);