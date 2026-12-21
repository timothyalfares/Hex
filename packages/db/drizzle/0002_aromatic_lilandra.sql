ALTER TABLE "change_order" DROP CONSTRAINT "change_order_organization_id_organization_id_fk";
--> statement-breakpoint
ALTER TABLE "change_order" DROP CONSTRAINT "change_order_project_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "milestone" DROP CONSTRAINT "milestone_organization_id_organization_id_fk";
--> statement-breakpoint
ALTER TABLE "milestone" DROP CONSTRAINT "milestone_project_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_organization_id_organization_id_fk";
--> statement-breakpoint
ALTER TABLE "milestone" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "milestone" ADD COLUMN "revision_note" text;--> statement-breakpoint
ALTER TABLE "milestone" ADD COLUMN "revision_requested_at" timestamp;--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "milestone_project_sort_idx" ON "milestone" USING btree ("project_id","sort_order");--> statement-breakpoint
CREATE INDEX "project_org_status_idx" ON "project" USING btree ("organization_id","status");--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_title_non_empty_chk" CHECK (length(btrim("milestone"."title")) > 0);--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_amount_non_negative_chk" CHECK ("milestone"."amount_minor" >= 0);--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_sort_order_non_negative_chk" CHECK ("milestone"."sort_order" >= 0);--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_status_chk" CHECK ("milestone"."status" IN ('pending', 'in_progress', 'ready_for_review', 'signed_off'));--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_currency_chk" CHECK ("milestone"."currency" IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD'));--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_signoff_pair_chk" CHECK ((("milestone"."status" = 'signed_off') = ("milestone"."signed_off_at" IS NOT NULL AND "milestone"."signed_off_by" IS NOT NULL)) AND ("milestone"."signed_off_by" IS NULL OR length(btrim("milestone"."signed_off_by")) >= 2));--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_revision_pair_chk" CHECK ((("milestone"."revision_note" IS NULL) = ("milestone"."revision_requested_at" IS NULL)) AND ("milestone"."revision_note" IS NULL OR length(btrim("milestone"."revision_note")) > 0));--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_title_non_empty_chk" CHECK (length(btrim("project"."title")) > 0);--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_portal_token_chk" CHECK ("project"."portal_token" ~ '^[A-Za-z0-9_-]{43,}$');--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_status_chk" CHECK ("project"."status" IN ('inquiry', 'proposal', 'active', 'completed', 'archived'));--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_currency_chk" CHECK ("project"."currency" IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD'));