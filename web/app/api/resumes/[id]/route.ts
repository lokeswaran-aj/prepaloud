import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { resumes } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { logger } from "@/lib/logger";
import { cancelBackgroundTask, resumeTaskKey } from "@/lib/parse-cancellation";
import { getUserResumeById, serializeResume } from "@/lib/resumes";
import { deleteResumeObject } from "@/lib/storage";

const idParamSchema = z.uuid();

const patchResumeSchema = z
  .object({
    isDefault: z.literal(true).optional(),
    fileName: z.string().trim().min(1).max(140).optional(),
  })
  .refine((data) => data.isDefault !== undefined || data.fileName !== undefined, {
    message: "Provide at least one field to update.",
  });

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Invalid resume ID." }, { status: 400 });
  }

  const row = await getUserResumeById(session.user.id, id);
  if (!row) {
    return noStoreJson({ error: "Resume not found." }, { status: 404 });
  }

  return noStoreJson({ resume: serializeResume(row) });
}

export async function PATCH(request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Invalid resume ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStoreJson({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = patchResumeSchema.safeParse(body);
  if (!parsed.success) {
    return noStoreJson(
      { error: parsed.error.issues[0]?.message ?? "Invalid update payload." },
      { status: 400 },
    );
  }

  const existing = await getUserResumeById(session.user.id, id);
  if (!existing) {
    return noStoreJson({ error: "Resume not found." }, { status: 404 });
  }

  const db = getDb();
  const updated = await db.transaction(async (tx) => {
    if (parsed.data.isDefault) {
      await tx
        .update(resumes)
        .set({ isDefault: false })
        .where(eq(resumes.userId, session.user.id));
    }

    const [row] = await tx
      .update(resumes)
      .set({
        ...(parsed.data.isDefault ? { isDefault: true } : {}),
        ...(parsed.data.fileName ? { fileName: parsed.data.fileName } : {}),
      })
      .where(and(eq(resumes.id, id), eq(resumes.userId, session.user.id)))
      .returning();

    return row;
  });

  if (!updated) {
    return noStoreJson({ error: "Resume not found." }, { status: 404 });
  }

  revalidateDashboardRoutes();
  return noStoreJson({ resume: serializeResume(updated) });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Invalid resume ID." }, { status: 400 });
  }

  const existing = await getUserResumeById(session.user.id, id);
  if (!existing) {
    return noStoreJson({ error: "Resume not found." }, { status: 404 });
  }

  const db = getDb();
  await db.transaction(async (tx) => {
    await tx
      .delete(resumes)
      .where(and(eq(resumes.id, id), eq(resumes.userId, session.user.id)));

    if (existing.isDefault) {
      const [nextDefault] = await tx
        .select({ id: resumes.id })
        .from(resumes)
        .where(eq(resumes.userId, session.user.id))
        .orderBy(desc(resumes.createdAt))
        .limit(1);

      if (nextDefault) {
        await tx
          .update(resumes)
          .set({ isDefault: true })
          .where(eq(resumes.id, nextDefault.id));
      }
    }
  });

  // Abort any in-flight Gemini parse on this instance immediately
  cancelBackgroundTask(resumeTaskKey(id));

  try {
    await deleteResumeObject(existing.storageKey);
  } catch (error) {
    logger.warn("Failed to remove deleted resume object from storage", {
      event: "resume.storage_delete_failed",
      userId: session.user.id,
      resumeId: id,
      error,
    });
  }

  revalidateDashboardRoutes();
  return noStoreJson({ deleted: true });
}
