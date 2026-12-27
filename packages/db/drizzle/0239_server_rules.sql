CREATE TABLE "core_server_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"storage_limit_mb" integer,
	"workspaces_per_person" integer,
	"unpaid_grace_days" integer,
	"delete_restore_days" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_server_rules_id_check" CHECK ("core_server_rules"."id" = 'default'),
	CONSTRAINT "core_server_rules_storage_limit_mb_check" CHECK ("core_server_rules"."storage_limit_mb" >= 100),
	CONSTRAINT "core_server_rules_workspaces_per_person_check" CHECK ("core_server_rules"."workspaces_per_person" between 1 and 100),
	CONSTRAINT "core_server_rules_unpaid_grace_days_check" CHECK ("core_server_rules"."unpaid_grace_days" between 0 and 90),
	CONSTRAINT "core_server_rules_delete_restore_days_check" CHECK ("core_server_rules"."delete_restore_days" between 1 and 365)
);
--> statement-breakpoint
CREATE TABLE "core_workspace_overrides" (
	"org_id" text PRIMARY KEY DEFAULT nullif(current_setting('app.org_id', true), '') NOT NULL,
	"storage_limit_mb" integer NOT NULL,
	"reason" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"granted_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_workspace_overrides_storage_limit_mb_check" CHECK ("core_workspace_overrides"."storage_limit_mb" >= 100),
	CONSTRAINT "core_workspace_overrides_reason_check" CHECK (char_length(trim("core_workspace_overrides"."reason")) >= 3)
);
--> statement-breakpoint
ALTER TABLE "core_workspace_overrides" ADD CONSTRAINT "core_workspace_overrides_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."core_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE core_workspace_overrides ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE core_workspace_overrides FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY core_tenant ON core_workspace_overrides USING (core_tenant_visible(org_id)) WITH CHECK (core_tenant_visible(org_id));