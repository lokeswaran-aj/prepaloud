import { and, eq } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { interviewSessions, interviewTranscriptTurns } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { logger } from "@/lib/logger";
import { gradeInterviewSessionInBackground } from "@/lib/session-grader";
import { getUserSession } from "@/lib/sessions";

const uuidParamSchema = z.uuid();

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
  const [row] = await db
    .select()
    .from(interviewSessions)
    .where(
      and(
        eq(interviewSessions.id, id),
        eq(interviewSessions.userId, authSession.user.id),
      ),
    )
    .limit(1);

  if (!row) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  if (row.status !== "completed") {
    return noStoreJson(
      { error: "Finish the screening interview before generating feedback." },
      { status: 409 },
    );
  }

  const userTurns = await db
    .select({ id: interviewTranscriptTurns.id })
    .from(interviewTranscriptTurns)
    .where(
      and(
        eq(interviewTranscriptTurns.sessionId, id),
        eq(interviewTranscriptTurns.role, "user"),
      ),
    )
    .limit(1);

  if (userTurns.length === 0) {
    return noStoreJson(
      {
        error:
          "No candidate responses were recorded in this session, so a feedback report cannot be generated.",
      },
      { status: 409 },
    );
  }

  await db
    .update(interviewSessions)
    .set({ feedbackStatus: "processing" })
    .where(eq(interviewSessions.id, id));

  revalidateDashboardRoutes();
  after(() => gradeInterviewSessionInBackground(id));

  logger.info("Manual session feedback grading requested", {
    event: "session.regrade_requested",
    sessionId: id,
    userId: authSession.user.id,
  });

  const updated = await getUserSession(authSession.user.id, id);
  return noStoreJson({ session: updated }, { status: 202 });
}
