CREATE TABLE "core_plugin_access" (
	"org_id" text DEFAULT nullif(current_setting('app.org_id', true), '') NOT NULL,
	"plugin" text NOT NULL,
	"access" text NOT NULL,
	"kept" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_plugin_access_pkey" PRIMARY KEY("org_id","plugin"),
	CONSTRAINT "core_plugin_access_access_check" CHECK ("core_plugin_access"."access" IN ('full', 'warning', 'read_only', 'off'))
);
--> statement-breakpoint
ALTER TABLE "core_plugins" ADD COLUMN "needs_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "core_plugin_access" ADD CONSTRAINT "core_plugin_access_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."core_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_plugin_access" ADD CONSTRAINT "core_plugin_access_plugin_fkey" FOREIGN KEY ("plugin") REFERENCES "public"."core_plugins"("name") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "core_plugin_access_plugin_idx" ON "core_plugin_access" USING btree ("plugin");--> statement-breakpoint
ALTER TABLE core_plugin_access ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE core_plugin_access FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY core_tenant ON core_plugin_access USING (core_tenant_visible(org_id)) WITH CHECK (core_tenant_visible(org_id));