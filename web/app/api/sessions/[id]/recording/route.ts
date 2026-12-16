import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { interviewSessions } from "@/db/schema";
import { noStoreJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { logger } from "@/lib/logger";
import {
  downloadStorageObject,
  downloadStorageObjectRange,
  getStorageObjectMetadata,
} from "@/lib/storage";

const uuidParamSchema = z.uuid();

type ParsedByteRange =
  | { kind: "valid"; start: number; end: number }
  | { kind: "unsatisfiable" }
  | { kind: "ignore" };

function parseByteRange(
  rangeHeader: string,
  totalSize: number,
): ParsedByteRange {
  // Per RFC 9110 §14.1.2, ignore syntactically unsupported/multi-range headers and serve 200.
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return { kind: "ignore" };

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return { kind: "ignore" };

  if (!rawStart && rawEnd) {
    const suffixLength = Number(rawEnd);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { kind: "unsatisfiable" };
    }
    const start = Math.max(0, totalSize - suffixLength);
    return { kind: "valid", start, end: totalSize - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd ? Math.min(totalSize - 1, Number(rawEnd)) : totalSize - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) {
    return { kind: "ignore" };
  }
  if (start >= totalSize || end < start) {
    return { kind: "unsatisfiable" };
  }

  return { kind: "valid", start, end };
}

export async function GET(
  request: Request,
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

  const [sessionRow] = await getDb()
    .select({
      id: interviewSessions.id,
      recordingStorageKey: interviewSessions.recordingStorageKey,
    })
    .from(interviewSessions)
    .where(
      and(
        eq(interviewSessions.id, id),
        eq(interviewSessions.userId, authSession.user.id),
      ),
    )
    .limit(1);

  if (!sessionRow || !sessionRow.recordingStorageKey) {
    return noStoreJson(
      { error: "Audio recording is not available for this session." },
      { status: 404 },
    );
  }

  const storageKey = sessionRow.recordingStorageKey;

  try {
    const meta = await getStorageObjectMetadata(storageKey);
    if (!meta || meta.size <= 0) {
      return noStoreJson(
        { error: "Audio recording could not be found." },
        { status: 404 },
      );
    }

    const contentType =
      meta.contentType ??
      (storageKey.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg");
    const rangeHeader = request.headers.get("range");

    if (rangeHeader) {
      const range = parseByteRange(rangeHeader, meta.size);
      if (range.kind === "unsatisfiable") {
        return new NextResponse(null, {
          status: 416,
          headers: {
            "Content-Range": `bytes */${meta.size}`,
            "Cache-Control": "private, no-store",
          },
        });
      }

      if (range.kind === "valid") {
        const slice = await downloadStorageObjectRange(
          storageKey,
          range.start,
          range.end,
        );
        return new NextResponse(new Uint8Array(slice), {
          status: 206,
          headers: {
            "Content-Type": contentType,
            "Content-Length": String(slice.byteLength),
            "Content-Range": `bytes ${range.start}-${range.end}/${meta.size}`,
            "Accept-Ranges": "bytes",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    }

    const buffer = await downloadStorageObject(storageKey);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buffer.byteLength),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    logger.error("Failed to serve session audio recording", {
      event: "session.recording_download_failed",
      sessionId: id,
      storageKey,
      error: error instanceof Error ? error.message : String(error),
    });
    return noStoreJson(
      { error: "Could not load audio recording." },
      { status: 500 },
    );
  }
}
