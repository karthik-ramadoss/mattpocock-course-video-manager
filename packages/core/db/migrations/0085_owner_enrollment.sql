CREATE TABLE "course-video-manager_owner_enrollment" (
	"id" integer PRIMARY KEY NOT NULL,
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" varchar(255),
	"completed_at" timestamp with time zone,
	CONSTRAINT "owner_enrollment_singleton" CHECK ("course-video-manager_owner_enrollment"."id" = 1),
	CONSTRAINT "owner_enrollment_complete" CHECK (("course-video-manager_owner_enrollment"."user_id" IS NULL) = ("course-video-manager_owner_enrollment"."completed_at" IS NULL))
);

--> statement-breakpoint
ALTER TABLE "course-video-manager_owner_enrollment" ADD CONSTRAINT "owner_enrollment_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."course-video-manager_user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Drizzle applies pending migrations and inserts their journal rows in a
-- single transaction. All earlier rows must have been inserted by this
-- transaction. An upgrade, even of an instance containing only the seed
-- accounts, has at least one previously committed row.
WITH designation AS (
  SELECT current_setting('cvm.first_owner_issuer', true) AS issuer,
         current_setting('cvm.first_owner_subject', true) AS subject
)
INSERT INTO "course-video-manager_owner_enrollment" ("id", "issuer", "subject")
SELECT 1, issuer, subject
FROM designation
WHERE issuer LIKE 'https://_%'
  AND length(subject) BETWEEN 1 AND 255
  AND EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations")
  AND NOT EXISTS (
    SELECT 1
    FROM "drizzle"."__drizzle_migrations"
    WHERE xmin <> pg_current_xact_id()::xid
  );
--> statement-breakpoint
-- The seed rows remain as references. Only a designated fresh install
-- disables their credentials, before it has served any logins.
UPDATE "course-video-manager_user"
SET "deactivated_at" = CURRENT_TIMESTAMP
WHERE "id" IN ('user_matt', 'user_matt_legacy')
  AND EXISTS (SELECT 1 FROM "course-video-manager_owner_enrollment");
