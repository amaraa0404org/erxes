CREATE TABLE "core_plugin_audience" (
	"org_id" text DEFAULT nullif(current_setting('app.org_id', true), '') NOT NULL,
	"plugin" text NOT NULL,
	"account_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_plugin_audience_pkey" PRIMARY KEY("org_id","plugin")
);
--> statement-breakpoint
ALTER TABLE "core_plugins" ADD COLUMN "publisher" text;--> statement-breakpoint
ALTER TABLE "core_plugins" ADD COLUMN "audience" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "core_plugin_audience" ADD CONSTRAINT "core_plugin_audience_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."core_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_plugin_audience" ADD CONSTRAINT "core_plugin_audience_plugin_fkey" FOREIGN KEY ("plugin") REFERENCES "public"."core_plugins"("name") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_plugin_audience" ADD CONSTRAINT "core_plugin_audience_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "core_plugin_audience_plugin_idx" ON "core_plugin_audience" USING btree ("plugin");--> statement-breakpoint
CREATE INDEX "core_plugin_audience_account_idx" ON "core_plugin_audience" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "core_plugins" ADD CONSTRAINT "core_plugins_audience_check" CHECK ("core_plugins"."audience" IN ('all', 'listed'));--> statement-breakpoint
ALTER TABLE core_plugin_audience ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE core_plugin_audience FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY core_tenant ON core_plugin_audience USING (core_tenant_visible(org_id)) WITH CHECK (core_tenant_visible(org_id));
