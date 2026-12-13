CREATE TYPE "public"."job_parse_status" AS ENUM('processing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."job_source_type" AS ENUM('url', 'manual');--> statement-breakpoint
CREATE TABLE "job_postings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source_type" "job_source_type" NOT NULL,
	"source_url" text,
	"title" text NOT NULL,
	"company" text,
	"location" text,
	"raw_text" text DEFAULT '' NOT NULL,
	"parsed_data" jsonb,
	"parse_status" "job_parse_status" DEFAULT 'processing' NOT NULL,
	"parse_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_postings" ADD CONSTRAINT "job_postings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_postings_user_id_idx" ON "job_postings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "job_postings_user_created_idx" ON "job_postings" USING btree ("user_id","created_at");