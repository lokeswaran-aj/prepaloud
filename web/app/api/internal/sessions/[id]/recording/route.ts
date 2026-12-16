import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { interviewSessions } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { verifyAgentInternalAuth } from "@/lib/livekit";
import { logger } from "@/lib/logger";
import { deleteStorageObject, uploadStorageObject } from "@/lib/storage";

const uuidParamSchema = z.uuid();
const MAX_RECORDING_BYTES = 25 * 1024 * 1024; // 25 MiB (~50+ min at 48 kbps MP3)

const ALLOWED_AUDIO_TYPES: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
};

async function readBoundedBody(
  request: Request,
  maxBytes: number,
): Promise<{ buffer: Buffer } | { tooLarge: true }> {
  if (!request.body) {
    return { buffer: Buffer.alloc(0) };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { buffer: Buffer.concat(chunks, total) };
}

export async function PUT(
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

  const rawContentType = (
    request.headers.get("content-type") ?? "audio/mpeg"
  )
    .split(";")[0]
    .trim()
    .toLowerCase();
  const ext = ALLOWED_AUDIO_TYPES[rawContentType];
  if (!ext) {
    return noStoreJson(
      { error: "Unsupported audio content type." },
      { status: 415 },
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredSize = Number(contentLengthHeader);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_RECORDING_BYTES) {
      return noStoreJson(
        { error: "Recording exceeds maximum allowed size." },
        { status: 413 },
      );
    }
  }

  const db = getDb();
  const [sessionRow] = await db
    .select({
      id: interviewSessions.id,
      userId: interviewSessions.userId,
      recordingStorageKey: interviewSessions.recordingStorageKey,
    })
    .from(interviewSessions)
    .where(eq(interviewSessions.id, id))
    .limit(1);

  if (!sessionRow) {
    return noStoreJson({ error: "Session not found." }, { status: 404 });
  }

  const readResult = await readBoundedBody(request, MAX_RECORDING_BYTES);
  if ("tooLarge" in readResult) {
    return noStoreJson(
      { error: "Recording exceeds maximum allowed size." },
      { status: 413 },
    );
  }
  const { buffer } = readResult;
  if (buffer.byteLength === 0) {
    return noStoreJson(
      { error: "Recording body must not be empty." },
      { status: 400 },
    );
  }

  const storageKey = `recordings/${sessionRow.userId}/${sessionRow.id}.${ext}`;
  const canonicalContentType = ext === "ogg" ? "audio/ogg" : "audio/mpeg";

  try {
    await uploadStorageObject({
      key: storageKey,
      buffer,
      contentType: canonicalContentType,
      cacheControl: "private, no-store",
    });

    const updated = await db
      .update(interviewSessions)
      .set({ recordingStorageKey: storageKey })
      .where(eq(interviewSessions.id, sessionRow.id))
      .returning({ id: interviewSessions.id });

    if (updated.length === 0) {
      // Session was deleted while the recording was uploading — avoid orphaning GCS object.
      await deleteStorageObject(storageKey).catch(() => {});
      return noStoreJson({ error: "Session not found." }, { status: 404 });
    }

    if (
      sessionRow.recordingStorageKey &&
      sessionRow.recordingStorageKey !== storageKey
    ) {
      await deleteStorageObject(sessionRow.recordingStorageKey).catch(() => {});
    }

    revalidateDashboardRoutes();

    logger.info("Interview audio recording stored", {
      event: "session.recording_uploaded",
      sessionId: sessionRow.id,
      storageKey,
      sizeBytes: buffer.byteLength,
      contentType: canonicalContentType,
    });

    return noStoreJson({
      recordingStorageKey: storageKey,
      sizeBytes: buffer.byteLength,
    });
  } catch (error) {
    logger.error("Failed to store session audio recording", {
      event: "session.recording_upload_failed",
      sessionId: sessionRow.id,
      storageKey,
      error: error instanceof Error ? error.message : String(error),
    });
    return noStoreJson(
      { error: "Could not store audio recording." },
      { status: 500 },
    );
  }
}
