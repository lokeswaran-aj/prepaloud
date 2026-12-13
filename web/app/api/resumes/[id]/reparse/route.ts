import { after, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { resumes } from "@/db/schema";
import { getServerSession } from "@/lib/auth-session";
import { parseResumeInBackground } from "@/lib/resume-parser";
import { getUserResumeById, serializeResume } from "@/lib/resumes";

const idParamSchema = z.uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid resume ID." }, { status: 400 });
  }

  const row = await getUserResumeById(session.user.id, id);
  if (!row) {
    return NextResponse.json({ error: "Resume not found." }, { status: 404 });
  }

  const db = getDb();
  const [updated] = await db
    .update(resumes)
    .set({
      parseStatus: "processing",
      parseError: null,
    })
    .where(and(eq(resumes.id, id), eq(resumes.userId, session.user.id)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Resume not found." }, { status: 404 });
  }

  after(async () => {
    await parseResumeInBackground({
      resumeId: row.id,
      mimeType: row.mimeType,
      rawText: row.rawText,
      storageKey: row.storageKey,
    });
  });

  return NextResponse.json(
    { resume: serializeResume(updated) },
    { status: 202 },
  );
}
