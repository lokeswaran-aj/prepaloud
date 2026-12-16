import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { interviewSessions } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { logger } from "@/lib/logger";

const uuidParamSchema = z.uuid();

/**
 * Fallback endpoint called by the live interview room if the candidate ends a call
 * and the voice agent never persists completion (e.g., worker crash or empty room).
 * Never overwrites a session that was already completed or failed by the agent.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authSession = await getServerSession();
  if (!authSession) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!uuidParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  const db = getDb();
  const [existing] = await db
    .select()
    .from(interviewSessions)
    .where(
      and(
        eq(interviewSessions.id, id),
        eq(interviewSessions.userId, authSession.user.id),
      ),
    )
    .limit(1);

  if (!existing) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  if (existing.status === "completed" || existing.status === "failed") {
    return noStoreJson({ closed: true, alreadyEnded: true });
  }

  const now = new Date();
  const anchor = existing.startedAt ?? existing.createdAt;
  const elapsedSec = Math.max(
    0,
    Math.min(
      existing.targetDurationSec,
      Math.round((now.getTime() - anchor.getTime()) / 1000),
    ),
  );
  const nextStatus =
    existing.transcriptTurnCount > 0 ? "completed" : "failed";

  const updated = await db
    .update(interviewSessions)
    .set({
      status: nextStatus,
      endedReason: "candidate_disconnected",
      actualDurationSec: existing.actualDurationSec ?? elapsedSec,
      endedAt: now,
    })
    .where(
      and(
        eq(interviewSessions.id, id),
        eq(interviewSessions.userId, authSession.user.id),
        inArray(interviewSessions.status, ["created", "in_progress"]),
      ),
    )
    .returning({ id: interviewSessions.id });

  if (updated.length > 0) {
    logger.info("Interview session closed via candidate fallback endpoint", {
      event: "session.ended_fallback",
      sessionId: id,
      userId: authSession.user.id,
      status: nextStatus,
    });
    revalidateDashboardRoutes();
  }

  return noStoreJson({ closed: true, alreadyEnded: updated.length === 0 });
}
