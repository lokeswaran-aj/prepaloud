import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "@/db/auth-schema";
import { jobPostings } from "@/db/job-schema";
import { resumes } from "@/db/resume-schema";
import type {
  CoachingMoment,
  InterviewAgenda,
  SessionUsageMetrics,
  TopicScore,
} from "@/lib/session-schema";

export const interviewSessionStatusEnum = pgEnum("interview_session_status", [
  "created",
  "in_progress",
  "completed",
  "failed",
]);

export const interviewFeedbackStatusEnum = pgEnum("interview_feedback_status", [
  "pending",
  "processing",
  "ready",
  "failed",
]);

export const transcriptTurnRoleEnum = pgEnum("transcript_turn_role", [
  "user",
  "assistant",
]);

export const interviewSessions = pgTable(
  "interview_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    resumeId: uuid("resume_id").references(() => resumes.id, {
      onDelete: "set null",
    }),
    jobId: uuid("job_id").references(() => jobPostings.id, {
      onDelete: "set null",
    }),
    resumeFileName: text("resume_file_name").notNull(),
    jobTitle: text("job_title").notNull(),
    jobCompany: text("job_company"),
    roomName: text("room_name").notNull().unique(),
    status: interviewSessionStatusEnum("status").notNull().default("created"),
    feedbackStatus: interviewFeedbackStatusEnum("feedback_status")
      .notNull()
      .default("pending"),
    targetDurationSec: integer("target_duration_sec").notNull().default(600),
    actualDurationSec: integer("actual_duration_sec"),
    endedReason: text("ended_reason"),
    agenda: jsonb("agenda").$type<InterviewAgenda>().notNull(),
    transcriptTurnCount: integer("transcript_turn_count").notNull().default(0),
    recordingStorageKey: text("recording_storage_key"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("interview_sessions_user_id_idx").on(table.userId),
    index("interview_sessions_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
  ],
);

export const interviewTranscriptTurns = pgTable(
  "interview_transcript_turns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    seq: integer("seq").notNull(),
    role: transcriptTurnRoleEnum("role").notNull(),
    text: text("text").notNull(),
    startOffsetSec: real("start_offset_sec").notNull(),
    endOffsetSec: real("end_offset_sec").notNull(),
    topicId: text("topic_id"),
    interrupted: boolean("interrupted").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("interview_transcript_turns_session_seq_idx").on(
      table.sessionId,
      table.seq,
    ),
    index("interview_transcript_turns_session_offset_idx").on(
      table.sessionId,
      table.startOffsetSec,
    ),
  ],
);

export const interviewReports = pgTable("interview_reports", {
  sessionId: uuid("session_id")
    .primaryKey()
    .references(() => interviewSessions.id, { onDelete: "cascade" }),
  overallScore: integer("overall_score"),
  hireSignal: text("hire_signal"),
  summary: text("summary"),
  topicScores: jsonb("topic_scores").$type<TopicScore[]>().default([]).notNull(),
  strengths: jsonb("strengths").$type<string[]>().default([]).notNull(),
  gaps: jsonb("gaps").$type<string[]>().default([]).notNull(),
  coachingMoments: jsonb("coaching_moments")
    .$type<CoachingMoment[]>()
    .default([])
    .notNull(),
  usage: jsonb("usage").$type<SessionUsageMetrics>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const interviewSessionsRelations = relations(
  interviewSessions,
  ({ one, many }) => ({
    user: one(user, {
      fields: [interviewSessions.userId],
      references: [user.id],
    }),
    resume: one(resumes, {
      fields: [interviewSessions.resumeId],
      references: [resumes.id],
    }),
    job: one(jobPostings, {
      fields: [interviewSessions.jobId],
      references: [jobPostings.id],
    }),
    transcriptTurns: many(interviewTranscriptTurns),
    report: one(interviewReports, {
      fields: [interviewSessions.id],
      references: [interviewReports.sessionId],
    }),
  }),
);

export const interviewTranscriptTurnsRelations = relations(
  interviewTranscriptTurns,
  ({ one }) => ({
    session: one(interviewSessions, {
      fields: [interviewTranscriptTurns.sessionId],
      references: [interviewSessions.id],
    }),
  }),
);

export const interviewReportsRelations = relations(
  interviewReports,
  ({ one }) => ({
    session: one(interviewSessions, {
      fields: [interviewReports.sessionId],
      references: [interviewSessions.id],
    }),
  }),
);

export type InterviewSessionRow = typeof interviewSessions.$inferSelect;
export type NewInterviewSessionRow = typeof interviewSessions.$inferInsert;
export type InterviewTranscriptTurnRow =
  typeof interviewTranscriptTurns.$inferSelect;
export type InterviewReportRow = typeof interviewReports.$inferSelect;
