import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { interviewSessions } from "@/db/schema";
import { noStoreJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { mintInterviewToken } from "@/lib/livekit";
import { logger } from "@/lib/logger";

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

  const [row] = await getDb()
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

  if (row.status === "completed" || row.status === "failed") {
    return noStoreJson(
      { error: "This interview session has already ended." },
      { status: 409 },
    );
  }

  try {
    const { token, livekitUrl } = await mintInterviewToken({
      roomName: row.roomName,
      userId: authSession.user.id,
      participantName: authSession.user.name || "Candidate",
    });

    return noStoreJson({
      connection: {
        livekitUrl,
        roomName: row.roomName,
        token,
      },
    });
  } catch (error) {
    logger.error("Failed to mint reconnect token", {
      event: "session.token_failed",
      sessionId: id,
      userId: authSession.user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return noStoreJson(
      { error: "Could not issue a room token right now." },
      { status: 503 },
    );
  }
}
