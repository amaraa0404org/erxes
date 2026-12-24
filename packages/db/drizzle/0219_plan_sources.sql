CREATE TABLE "core_extension_values" (
	"extension" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_extension_values_pkey" PRIMARY KEY("extension","key")
);
--> statement-breakpoint
ALTER TABLE "core_entitlements" ALTER COLUMN "fetched_at" DROP NOT NULL;--> statement-breakpoint
-- "Not read yet" was the start of 1970.
UPDATE "core_entitlements" SET "fetched_at" = NULL WHERE "fetched_at" <= '1970-01-01T00:00:00Z';--> statement-breakpoint
-- Who pays belongs to whoever bills: the billing extension finds each customer here.
INSERT INTO "core_extension_values" ("extension", "key", "value")
SELECT 'billing', 'stripe-customer:' || "org_id", to_jsonb("stripe_customer_id")
FROM "core_entitlements" WHERE "stripe_customer_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "core_entitlements" DROP COLUMN "stripe_customer_id";
