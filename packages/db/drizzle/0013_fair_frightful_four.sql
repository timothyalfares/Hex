ALTER TABLE "change_order" ADD COLUMN "deliverable_url" text;--> statement-breakpoint
ALTER TABLE "change_order" ADD COLUMN "deliverable_label" text;--> statement-breakpoint
ALTER TABLE "milestone" ADD COLUMN "deliverable_url" text;--> statement-breakpoint
ALTER TABLE "milestone" ADD COLUMN "deliverable_label" text;--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_deliverable_url_chk" CHECK ("change_order"."deliverable_url" IS NULL OR ("change_order"."deliverable_url" ~ '^https://' AND length("change_order"."deliverable_url") <= 2048));--> statement-breakpoint
ALTER TABLE "change_order" ADD CONSTRAINT "change_order_deliverable_label_chk" CHECK ("change_order"."deliverable_label" IS NULL OR ("change_order"."deliverable_url" IS NOT NULL AND length(btrim("change_order"."deliverable_label")) BETWEEN 1 AND 60));--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_deliverable_url_chk" CHECK ("milestone"."deliverable_url" IS NULL OR ("milestone"."deliverable_url" ~ '^https://' AND length("milestone"."deliverable_url") <= 2048));--> statement-breakpoint
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_deliverable_label_chk" CHECK ("milestone"."deliverable_label" IS NULL OR ("milestone"."deliverable_url" IS NOT NULL AND length(btrim("milestone"."deliverable_label")) BETWEEN 1 AND 60));