import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { interviewSessions, jobPostings, resumes } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { getLiveKitEnv } from "@/lib/env";
import { buildInterviewAgenda } from "@/lib/interview-agenda";
import {
  buildRoomName,
  dispatchInterviewAgent,
  mintInterviewToken,
} from "@/lib/livekit";
import { logger } from "@/lib/logger";
import { createSessionSchema } from "@/lib/session-schema";
import { listUserSessions, serializeSessionDetail } from "@/lib/sessions";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const sessions = await listUserSessions(session.user.id);
  return noStoreJson({ sessions });
}

export async function POST(request: Request) {
  const authSession = await getServerSession();
  if (!authSession) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStoreJson(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const parsed = createSessionSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return noStoreJson(
      { error: firstIssue?.message ?? "Invalid session input." },
      { status: 400 },
    );
  }

  const { resumeId, jobId, targetDurationSec, mode, difficulty } = parsed.data;
  const userId = authSession.user.id;

  // Fail fast if LiveKit credentials are missing in production
  try {
    getLiveKitEnv();
  } catch (error) {
    logger.error("LiveKit is not configured", {
      event: "session.livekit_not_configured",
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return noStoreJson(
      { error: "Live interview rooms are not configured right now." },
      { status: 503 },
    );
  }

  const db = getDb();
  const [[resume], [job]] = await Promise.all([
    db
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
      .limit(1),
    db
      .select()
      .from(jobPostings)
      .where(and(eq(jobPostings.id, jobId), eq(jobPostings.userId, userId)))
      .limit(1),
  ]);

  if (!resume) {
    return noStoreJson({ error: "Selected resume was not found." }, { status: 404 });
  }
  if (resume.parseStatus !== "ready") {
    return noStoreJson(
      { error: "Wait for your resume to finish processing before starting." },
      { status: 409 },
    );
  }

  if (!job) {
    return noStoreJson(
      { error: "Selected job posting was not found." },
      { status: 404 },
    );
  }
  if (job.parseStatus !== "ready") {
    return noStoreJson(
      { error: "Wait for the job description to finish processing before starting." },
      { status: 409 },
    );
  }

  const sessionId = randomUUID();
  const roomName = buildRoomName(sessionId);
  const jobTitle = job.parsedData?.title?.trim() || job.title;
  const jobCompany = job.parsedData?.company?.trim() || job.company || null;

  const agenda = buildInterviewAgenda({
    parsedResume: resume.parsedData ?? null,
    parsedJob: job.parsedData ?? null,
    jobTitle,
    jobCompany,
    targetDurationSec,
    mode,
    difficulty,
  });

  const [created] = await db
    .insert(interviewSessions)
    .values({
      id: sessionId,
      userId,
      resumeId: resume.id,
      jobId: job.id,
      resumeFileName: resume.fileName,
      jobTitle,
      jobCompany,
      roomName,
      status: "created",
      feedbackStatus: "pending",
      targetDurationSec,
      agenda,
      transcriptTurnCount: 0,
    })
    .returning();

  if (!created) {
    return noStoreJson(
      { error: "Failed to create interview session." },
      { status: 500 },
    );
  }

  try {
    await dispatchInterviewAgent({ roomName, sessionId: created.id });
    const { token, livekitUrl } = await mintInterviewToken({
      roomName,
      userId,
      participantName: authSession.user.name || "Candidate",
    });

    logger.info("Interview session created and agent dispatched", {
      event: "session.created",
      sessionId: created.id,
      userId,
      roomName,
      topicCount: agenda.topics.length,
      targetDurationSec,
      mode,
      difficulty,
    });

    revalidateDashboardRoutes();

    return noStoreJson(
      {
        session: serializeSessionDetail(created),
        connection: {
          livekitUrl,
          roomName,
          token,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    logger.error("Failed to dispatch LiveKit interview agent", {
      event: "session.dispatch_failed",
      sessionId: created.id,
      userId,
      roomName,
      error: error instanceof Error ? error.message : String(error),
    });

    await db
      .update(interviewSessions)
      .set({
        status: "failed",
        endedReason: "dispatch_failed",
        endedAt: new Date(),
      })
      .where(eq(interviewSessions.id, created.id));

    revalidateDashboardRoutes();

    return noStoreJson(
      {
        error:
          "Could not connect to the live interview server. Please verify LiveKit is running and try again.",
      },
      { status: 503 },
    );
  }
}
