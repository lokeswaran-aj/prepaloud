import { eq } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import {
  interviewReports,
  interviewSessions,
  interviewTranscriptTurns,
} from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { verifyAgentInternalAuth } from "@/lib/livekit";
import { logger } from "@/lib/logger";
import { gradeInterviewSessionInBackground } from "@/lib/session-grader";
import { completeSessionSchema } from "@/lib/session-schema";

const uuidParamSchema = z.uuid();

export async function POST(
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStoreJson(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const parsed = completeSessionSchema.safeParse(body);
  if (!parsed.success) {
    return noStoreJson(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid completion payload.",
      },
      { status: 400 },
    );
  }

  const db = getDb();
  const [existing] = await db
    .select()
    .from(interviewSessions)
    .where(eq(interviewSessions.id, id))
    .limit(1);

  if (!existing) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  const now = new Date();
  const computedDurationSec =
    parsed.data.actualDurationSec ??
    (existing.startedAt
      ? Math.max(
          0,
          Math.round((now.getTime() - existing.startedAt.getTime()) / 1000),
        )
      : 0);

  const turns = parsed.data.transcript;
  const shouldGrade =
    parsed.data.status === "completed" &&
    turns.some((turn) => turn.role === "user" && turn.text.trim().length > 0);

  await db.transaction(async (tx) => {
    await tx
      .update(interviewSessions)
      .set({
        status: parsed.data.status,
        feedbackStatus: shouldGrade ? "processing" : "pending",
        endedReason: parsed.data.endedReason,
        actualDurationSec: computedDurationSec,
        transcriptTurnCount: turns.length,
        startedAt: existing.startedAt ?? now,
        endedAt: now,
      })
      .where(eq(interviewSessions.id, id));

    // Replace transcript turns atomically so retries are idempotent
    await tx
      .delete(interviewTranscriptTurns)
      .where(eq(interviewTranscriptTurns.sessionId, id));

    if (turns.length > 0) {
      await tx.insert(interviewTranscriptTurns).values(
        turns.map((turn, idx) => ({
          sessionId: id,
          externalId: turn.id,
          seq: idx,
          role: turn.role,
          text: turn.text,
          startOffsetSec: turn.startOffsetSec,
          endOffsetSec: turn.endOffsetSec,
          topicId: turn.topicId,
          interrupted: turn.interrupted,
        })),
      );
    }

    if (parsed.data.usage) {
      await tx
        .insert(interviewReports)
        .values({
          sessionId: id,
          usage: parsed.data.usage,
        })
        .onConflictDoUpdate({
          target: interviewReports.sessionId,
          set: {
            usage: parsed.data.usage,
            updatedAt: now,
          },
        });
    }
  });

  revalidateDashboardRoutes();

  if (shouldGrade) {
    after(() => gradeInterviewSessionInBackground(id));
  }

  logger.info("Interview session completed by voice agent", {
    event: "session.completed",
    sessionId: id,
    status: parsed.data.status,
    endedReason: parsed.data.endedReason,
    actualDurationSec: computedDurationSec,
    transcriptTurns: turns.length,
    gradingQueued: shouldGrade,
  });

  return noStoreJson({ saved: true, gradingQueued: shouldGrade });
}
