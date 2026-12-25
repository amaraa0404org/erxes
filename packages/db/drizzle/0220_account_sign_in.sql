CREATE TABLE "core_account_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"token" text NOT NULL,
	"method" text,
	"ip_address" text,
	"user_agent" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core_account_two_factors" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"failed_verification_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "core_account_verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "core_account_codes" ALTER COLUMN "sent_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "core_account_identities" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "email_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "two_factor_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "core_account_identities" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "core_account_identities" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "core_account_sessions" ADD CONSTRAINT "core_account_sessions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_account_two_factors" ADD CONSTRAINT "core_account_two_factors_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_sessions_token_key" ON "core_account_sessions" USING btree ("token");--> statement-breakpoint
CREATE INDEX "core_account_sessions_account_idx" ON "core_account_sessions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "core_account_sessions_expires_idx" ON "core_account_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_two_factors_account_key" ON "core_account_two_factors" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "core_account_verifications_identifier_idx" ON "core_account_verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "core_account_verifications_expires_idx" ON "core_account_verifications" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "core_accounts_email_key" ON "core_accounts" USING btree ("email");--> statement-breakpoint
ALTER TABLE "core_account_codes" DROP COLUMN "code_hash";--> statement-breakpoint
ALTER TABLE "core_account_codes" DROP COLUMN "tries";--> statement-breakpoint
ALTER TABLE "core_account_codes" DROP COLUMN "expires_at";--> statement-breakpoint
ALTER TABLE "core_account_identities" DROP COLUMN "last_used_at";--> statement-breakpoint
-- Better Auth keeps sign-in now: the email moves to the account, the password to its identities.
-- An authenticator app is set up again: its secret was sealed another way. Everyone signs in anew.
DO $move$
DECLARE
  previous_role text := current_setting('role');
BEGIN
  IF row_security_active('core_accounts') AND pg_has_role(current_user, 'erxes_core_system', 'SET') THEN
    SET LOCAL ROLE erxes_core_system;
  END IF;

  IF row_security_active('core_accounts') THEN
    RAISE EXCEPTION 'Migration 0220 needs access to every account. Run as a login that can SET ROLE erxes_core_system or bypass row level security.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE core_accounts SET email = login.email, email_verified = login.email_verified_at IS NOT NULL
    FROM core_account_logins login WHERE login.account_id = core_accounts.id;

  INSERT INTO core_account_identities (id, account_id, method, subject, password_hash)
  SELECT 'password-' || account_id, account_id, 'credential', account_id, password_hash
  FROM core_account_logins WHERE password_hash IS NOT NULL;

  -- An account nobody could sign in to.
  DELETE FROM core_accounts WHERE email IS NULL;
  DELETE FROM core_account_codes;

  -- Other migrations share this transaction, possibly under an explicit SET ROLE.
  IF current_setting('role') <> previous_role THEN
    PERFORM set_config('role', previous_role, true);
  END IF;
END $move$;
--> statement-breakpoint
ALTER TABLE core_accounts ALTER COLUMN email SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "core_account_identities" ADD CONSTRAINT "core_account_identities_password_check" CHECK (("core_account_identities"."method" = 'credential') = ("core_account_identities"."password_hash" is not null));--> statement-breakpoint
ALTER TABLE "core_account_logins" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "core_account_logins" CASCADE;--> statement-breakpoint
ALTER TABLE core_account_sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_sessions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_account_sessions USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
ALTER TABLE core_account_two_factors ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_two_factors FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_account_two_factors USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
-- Proofs may exist before their account: with no policy, only system work reads them.
ALTER TABLE core_account_verifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_verifications FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_account_sessions, core_account_two_factors, core_account_verifications TO erxes_core_system;
