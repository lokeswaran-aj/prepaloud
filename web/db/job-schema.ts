import { relations } from "drizzle-orm";
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "@/db/auth-schema";
import type { ParsedJob } from "@/lib/job-schema";

export const jobSourceTypeEnum = pgEnum("job_source_type", ["url", "manual"]);

export const jobParseStatusEnum = pgEnum("job_parse_status", [
  "processing",
  "ready",
  "failed",
]);

export const jobPostings = pgTable(
  "job_postings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sourceType: jobSourceTypeEnum("source_type").notNull(),
    sourceUrl: text("source_url"),
    title: text("title").notNull(),
    company: text("company"),
    location: text("location"),
    rawText: text("raw_text").notNull().default(""),
    parsedData: jsonb("parsed_data").$type<ParsedJob>(),
    parseStatus: jobParseStatusEnum("parse_status")
      .notNull()
      .default("processing"),
    parseError: text("parse_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("job_postings_user_id_idx").on(table.userId),
    index("job_postings_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const jobPostingsRelations = relations(jobPostings, ({ one }) => ({
  user: one(user, {
    fields: [jobPostings.userId],
    references: [user.id],
  }),
}));

export type JobPostingRow = typeof jobPostings.$inferSelect;
export type NewJobPostingRow = typeof jobPostings.$inferInsert;
