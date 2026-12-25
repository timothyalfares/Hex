CREATE TABLE "billing_webhook_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"event_created_at" timestamp with time zone NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_webhook_event_event_id_unique" UNIQUE("event_id")
);
--> statement-breakpoint
ALTER TABLE "billing_webhook_event" ADD CONSTRAINT "billing_webhook_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_webhook_event_org_processed_idx" ON "billing_webhook_event" USING btree ("organization_id","processed_at");