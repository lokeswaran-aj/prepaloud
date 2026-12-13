import { and, count, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { resumes, type ResumeRow } from "@/db/schema";
import type { ResumeListItem } from "@/lib/resume-schema";

export function serializeResume(row: ResumeRow): ResumeListItem {
  return {
    id: row.id,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    isDefault: row.isDefault,
    parseStatus: row.parseStatus,
    parseError: row.parseError,
    parsedData: row.parsedData ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listUserResumes(userId: string): Promise<ResumeListItem[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(resumes)
    .where(eq(resumes.userId, userId))
    .orderBy(desc(resumes.isDefault), desc(resumes.createdAt));

  return rows.map(serializeResume);
}

export async function getUserResumeById(
  userId: string,
  resumeId: string,
): Promise<ResumeRow | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);

  return row ?? null;
}

export async function getUserResumeCount(userId: string): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ value: count() })
    .from(resumes)
    .where(eq(resumes.userId, userId));

  return row?.value ?? 0;
}
