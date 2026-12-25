CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "invitation_org_status_idx" ON "invitation" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "audit_org_action_created_idx" ON "audit_log" USING btree ("organization_id","action","created_at");--> statement-breakpoint
CREATE INDEX "invoice_org_status_idx" ON "invoice" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "invoice_org_created_idx" ON "invoice" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "invoice_item_source_idx" ON "invoice_item" USING btree ("source_type","source_id");