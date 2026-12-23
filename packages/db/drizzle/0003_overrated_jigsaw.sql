ALTER TABLE "change_order" ADD COLUMN "sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "change_order" ADD COLUMN "declined_at" timestamp;--> statement-breakpoint
ALTER TABLE "change_order" ADD COLUMN "declined_by" text;--> statement-breakpoint
ALTER TABLE "change_order" ADD COLUMN "decline_note" text;--> statement-breakpoint
CREATE INDEX "change_order_project_status_idx" ON "change_order" USING btree ("project_id","status");--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_title_non_empty_chk" CHECK (length(btrim("change_order"."title")) > 0);--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_status_chk" CHECK ("change_order"."status" IN ('draft', 'sent', 'approved', 'declined'));--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_currency_chk" CHECK ("change_order"."currency" IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD'));--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_days_delta_chk" CHECK ("change_order"."days_delta" BETWEEN -3650 AND 3650);--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_non_noop_chk" CHECK ("change_order"."amount_delta_minor" <> 0 OR "change_order"."days_delta" <> 0);--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_sent_at_chk" CHECK (("change_order"."status" = 'draft') = ("change_order"."sent_at" IS NULL));--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_approved_pair_chk" CHECK ((("change_order"."status" = 'approved') = ("change_order"."approved_at" IS NOT NULL AND "change_order"."approved_by" IS NOT NULL)) AND ("change_order"."approved_by" IS NULL OR length(btrim("change_order"."approved_by")) >= 2));--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_declined_pair_chk" CHECK ((("change_order"."status" = 'declined') = ("change_order"."declined_at" IS NOT NULL AND "change_order"."declined_by" IS NOT NULL)) AND ("change_order"."declined_by" IS NULL OR length(btrim("change_order"."declined_by")) >= 2));--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_decline_note_chk" CHECK (("change_order"."decline_note" IS NULL) OR ("change_order"."status" = 'declined' AND length(btrim("change_order"."decline_note")) > 0));