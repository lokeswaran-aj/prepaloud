CREATE TYPE "public"."interview_feedback_status" AS ENUM('pending', 'processing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."interview_session_status" AS ENUM('created', 'in_progress', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."transcript_turn_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TABLE "interview_reports" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"overall_score" integer,
	"hire_signal" text,
	"summary" text,
	"topic_scores" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"strengths" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"gaps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"coaching_moments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"usage" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interview_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"resume_id" uuid,
	"job_id" uuid,
	"resume_file_name" text NOT NULL,
	"job_title" text NOT NULL,
	"job_company" text,
	"room_name" text NOT NULL,
	"status" "interview_session_status" DEFAULT 'created' NOT NULL,
	"feedback_status" "interview_feedback_status" DEFAULT 'pending' NOT NULL,
	"target_duration_sec" integer DEFAULT 600 NOT NULL,
	"actual_duration_sec" integer,
	"ended_reason" text,
	"agenda" jsonb NOT NULL,
	"transcript_turn_count" integer DEFAULT 0 NOT NULL,
	"recording_storage_key" text,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interview_sessions_room_name_unique" UNIQUE("room_name")
);
--> statement-breakpoint
CREATE TABLE "interview_transcript_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"seq" integer NOT NULL,
	"role" "transcript_turn_role" NOT NULL,
	"text" text NOT NULL,
	"start_offset_sec" real NOT NULL,
	"end_offset_sec" real NOT NULL,
	"topic_id" text,
	"interrupted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interview_reports" ADD CONSTRAINT "interview_reports_session_id_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_sessions" ADD CONSTRAINT "interview_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_sessions" ADD CONSTRAINT "interview_sessions_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_sessions" ADD CONSTRAINT "interview_sessions_job_id_job_postings_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job_postings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_transcript_turns" ADD CONSTRAINT "interview_transcript_turns_session_id_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interview_sessions_user_id_idx" ON "interview_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "interview_sessions_user_created_idx" ON "interview_sessions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "interview_transcript_turns_session_seq_idx" ON "interview_transcript_turns" USING btree ("session_id","seq");--> statement-breakpoint
CREATE INDEX "interview_transcript_turns_session_offset_idx" ON "interview_transcript_turns" USING btree ("session_id","start_offset_sec");