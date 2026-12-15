CREATE TABLE "core_account_links" (
	"org_id" text DEFAULT nullif(current_setting('app.org_id', true), '') NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"session_version" integer NOT NULL,
	"proof" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_account_links_pkey" PRIMARY KEY("org_id","user_id"),
	CONSTRAINT "core_account_links_proof_check" CHECK ("core_account_links"."proof" IN ('password', 'password_code'))
);
--> statement-breakpoint
ALTER TABLE "core_account_links" ADD CONSTRAINT "core_account_links_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."core_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_links_org_account_key" ON "core_account_links" USING btree ("org_id","account_id");--> statement-breakpoint
CREATE INDEX "core_account_links_account_idx" ON "core_account_links" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE core_account_links ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_links FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_tenant ON core_account_links USING (core_tenant_visible(org_id)) WITH CHECK (core_tenant_visible(org_id));
--> statement-breakpoint
ALTER TABLE core_account_links ADD CONSTRAINT core_account_links_user_org_fkey
  FOREIGN KEY (org_id, user_id) REFERENCES core_users (org_id, id) ON DELETE CASCADE;
