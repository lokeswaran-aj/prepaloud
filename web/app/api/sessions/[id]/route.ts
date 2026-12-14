import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { interviewSessions } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { logger } from "@/lib/logger";
import {
  cancelBackgroundTask,
  sessionGradeTaskKey,
} from "@/lib/parse-cancellation";
import { getUserSession } from "@/lib/sessions";

const uuidParamSchema = z.uuid();

export async function GET(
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

  const item = await getUserSession(authSession.user.id, id);
  if (!item) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  return noStoreJson({ session: item });
}

export async function DELETE(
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

  const deleted = await getDb()
    .delete(interviewSessions)
    .where(
      and(
        eq(interviewSessions.id, id),
        eq(interviewSessions.userId, authSession.user.id),
      ),
    )
    .returning({ id: interviewSessions.id });

  if (deleted.length === 0) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  cancelBackgroundTask(sessionGradeTaskKey(id), "deleted");

  logger.info("Interview session deleted", {
    event: "session.deleted",
    sessionId: id,
    userId: authSession.user.id,
  });

  revalidateDashboardRoutes();
  return noStoreJson({ deleted: true });
}
