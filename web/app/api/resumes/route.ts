import crypto from "node:crypto";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { resumes } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { logger } from "@/lib/logger";
import { parseResumeInBackground } from "@/lib/resume-parser";
import {
  detectResumeMimeType,
  extractResumeRawText,
  ResumeValidationError,
  sanitizeResumeFileName,
} from "@/lib/resume-text-extractor";
import {
  getUserResumeCount,
  listUserResumes,
  serializeResume,
} from "@/lib/resumes";
import { deleteResumeObject, uploadResumeObject } from "@/lib/storage";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const items = await listUserResumes(session.user.id);
  return noStoreJson({ resumes: items });
}

export async function POST(request: Request) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return noStoreJson(
      { error: "Expected multipart form data with a resume file." },
      { status: 400 },
    );
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    return noStoreJson(
      { error: "No resume file was provided." },
      { status: 400 },
    );
  }

  const fileName = sanitizeResumeFileName(fileEntry.name);
  const buffer = Buffer.from(await fileEntry.arrayBuffer());

  let mimeType: ReturnType<typeof detectResumeMimeType>;
  let rawText: string;

  try {
    mimeType = detectResumeMimeType(fileName, fileEntry.type, buffer);
    rawText = await extractResumeRawText(buffer, mimeType);
  } catch (error) {
    if (error instanceof ResumeValidationError) {
      return noStoreJson({ error: error.message }, { status: 400 });
    }
    logger.error("Failed to extract raw text from uploaded resume", {
      event: "resume.text_extract_failed",
      userId: session.user.id,
      error,
    });
    return noStoreJson(
      { error: "Unable to read this file. Try exporting a fresh PDF or DOCX." },
      { status: 400 },
    );
  }

  const ext = mimeType === "application/pdf" ? "pdf" : "docx";
  const storageKey = `resumes/${session.user.id}/${crypto.randomUUID()}.${ext}`;

  try {
    await uploadResumeObject({
      key: storageKey,
      buffer,
      contentType: mimeType,
    });
  } catch (error) {
    logger.error("Failed to upload resume to object storage", {
      event: "resume.storage_upload_failed",
      userId: session.user.id,
      error,
    });
    return noStoreJson(
      { error: "Could not store the resume file. Please try again." },
      { status: 500 },
    );
  }

  const db = getDb();
  let created;

  try {
    const existingCount = await getUserResumeCount(session.user.id);
    const shouldBeDefault = existingCount === 0;

    const [inserted] = await db
      .insert(resumes)
      .values({
        userId: session.user.id,
        fileName,
        mimeType,
        sizeBytes: buffer.byteLength,
        storageKey,
        rawText,
        parseStatus: "processing",
        isDefault: shouldBeDefault,
      })
      .returning();

    if (!inserted) {
      throw new Error("Failed to insert resume record.");
    }

    // Ensure at least one default exists if concurrent uploads happened
    if (!shouldBeDefault) {
      const defaults = await db
        .select({ id: resumes.id })
        .from(resumes)
        .where(eq(resumes.userId, session.user.id))
        .limit(1);
      if (defaults.length === 0) {
        await db
          .update(resumes)
          .set({ isDefault: true })
          .where(eq(resumes.id, inserted.id));
        inserted.isDefault = true;
      }
    }

    created = inserted;
  } catch (error) {
    await deleteResumeObject(storageKey).catch(() => undefined);
    logger.error("Failed to persist uploaded resume metadata", {
      event: "resume.db_insert_failed",
      userId: session.user.id,
      error,
    });
    return noStoreJson(
      { error: "Could not save resume metadata. Please try again." },
      { status: 500 },
    );
  }

  revalidateDashboardRoutes();

  // Schedule Gemini structured extraction after response is flushed to the user
  after(async () => {
    await parseResumeInBackground({
      resumeId: created.id,
      mimeType,
      rawText,
      storageKey,
      pdfBuffer: mimeType === "application/pdf" ? buffer : undefined,
    });
  });

  logger.info("Uploaded resume and queued background Gemini parsing", {
    event: "resume.uploaded",
    userId: session.user.id,
    resumeId: created.id,
    mimeType,
    sizeBytes: buffer.byteLength,
  });

  return noStoreJson(
    { resume: serializeResume(created) },
    { status: 201 },
  );
}
