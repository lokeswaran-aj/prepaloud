import { and, count, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { jobPostings, type JobPostingRow } from "@/db/schema";
import type { JobListItem } from "@/lib/job-schema";

export function serializeJob(row: JobPostingRow): JobListItem {
  return {
    id: row.id,
    sourceType: row.sourceType,
    sourceUrl: row.sourceUrl,
    title: row.title,
    company: row.company,
    location: row.location,
    parseStatus: row.parseStatus,
    parseError: row.parseError,
    parsedData: row.parsedData ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listUserJobs(userId: string): Promise<JobListItem[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(jobPostings)
    .where(eq(jobPostings.userId, userId))
    .orderBy(desc(jobPostings.createdAt));

  return rows.map(serializeJob);
}

export async function getUserJobById(
  userId: string,
  jobId: string,
): Promise<JobPostingRow | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(jobPostings)
    .where(and(eq(jobPostings.id, jobId), eq(jobPostings.userId, userId)))
    .limit(1);

  return row ?? null;
}

export async function getUserJobCount(userId: string): Promise<number> {
  const db = getDb();
  const [result] = await db
    .select({ value: count() })
    .from(jobPostings)
    .where(eq(jobPostings.userId, userId));

  return result?.value ?? 0;
}
