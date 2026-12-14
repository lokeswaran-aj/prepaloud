import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { interviewSessions, jobPostings, resumes, user } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { buildCustomVocabulary } from "@/lib/interview-agenda";
import { verifyAgentInternalAuth } from "@/lib/livekit";
import { logger } from "@/lib/logger";

const uuidParamSchema = z.uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!verifyAgentInternalAuth(request)) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!uuidParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  const db = getDb();
  const [sessionRow] = await db
    .select()
    .from(interviewSessions)
    .where(eq(interviewSessions.id, id))
    .limit(1);

  if (!sessionRow) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  const [[candidateRow], resumeRows, jobRows] = await Promise.all([
    db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, sessionRow.userId))
      .limit(1),
    sessionRow.resumeId
      ? db
          .select({ parsedData: resumes.parsedData })
          .from(resumes)
          .where(eq(resumes.id, sessionRow.resumeId))
          .limit(1)
      : Promise.resolve([]),
    sessionRow.jobId
      ? db
          .select({ parsedData: jobPostings.parsedData })
          .from(jobPostings)
          .where(eq(jobPostings.id, sessionRow.jobId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const parsedResume = resumeRows[0]?.parsedData ?? null;
  const parsedJob = jobRows[0]?.parsedData ?? null;

  if (sessionRow.status === "created") {
    await db
      .update(interviewSessions)
      .set({
        status: "in_progress",
        startedAt: sessionRow.startedAt ?? new Date(),
      })
      .where(eq(interviewSessions.id, sessionRow.id));

    revalidateDashboardRoutes();
    logger.info("Interview session started by voice agent", {
      event: "session.started",
      sessionId: sessionRow.id,
      roomName: sessionRow.roomName,
    });
  }

  const customVocabulary = buildCustomVocabulary({
    parsedResume,
    parsedJob,
    jobCompany: sessionRow.jobCompany,
  });

  return noStoreJson({
    sessionId: sessionRow.id,
    roomName: sessionRow.roomName,
    candidateName:
      parsedResume?.name?.trim() || candidateRow?.name?.trim() || "Candidate",
    jobTitle: sessionRow.jobTitle,
    jobCompany: sessionRow.jobCompany,
    targetDurationSec: sessionRow.targetDurationSec,
    agenda: sessionRow.agenda,
    parsedResume,
    parsedJob,
    customVocabulary,
  });
}
