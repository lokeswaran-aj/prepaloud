import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/auth-session";
import { logger } from "@/lib/logger";
import { getUserResumeById } from "@/lib/resumes";
import { downloadResumeObject } from "@/lib/storage";

const idParamSchema = z.uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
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

  let buffer: Buffer;
  try {
    buffer = await downloadResumeObject(row.storageKey);
  } catch (error) {
    logger.error("Failed to download resume object from storage", {
      event: "resume.storage_download_failed",
      userId: session.user.id,
      resumeId: id,
      error,
    });
    return NextResponse.json(
      { error: "Unable to load resume file from storage." },
      { status: 500 },
    );
  }

  const url = new URL(request.url);
  const forceDownload = url.searchParams.get("download") === "1";
  const isPdf = row.mimeType === "application/pdf";
  const disposition = !forceDownload && isPdf ? "inline" : "attachment";
  const safeName = row.fileName.replace(/["\\\r\n]/g, "_");

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": row.mimeType,
      "Content-Length": String(buffer.byteLength),
      "Content-Disposition": `${disposition}; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
