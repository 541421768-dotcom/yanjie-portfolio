CREATE TABLE "portfolio" (
	"id" integer PRIMARY KEY,
	"data" jsonb NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" text
);
--> statement-breakpoint
CREATE TABLE "site_footer" (
	"id" integer PRIMARY KEY,
	"data" jsonb NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" text
);
--> statement-breakpoint
CREATE TABLE "site_intro" (
	"id" integer PRIMARY KEY,
	"data" jsonb NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" text
);
