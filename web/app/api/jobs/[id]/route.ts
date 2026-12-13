import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { jobPostings } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateJobSchema } from "@/lib/job-schema";
import { getUserJobById, serializeJob } from "@/lib/jobs";
import { logger } from "@/lib/logger";
import { cancelBackgroundTask, jobTaskKey } from "@/lib/parse-cancellation";

const idParamSchema = z.uuid();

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
    return noStoreJson({ error: "Invalid job ID." }, { status: 400 });
  }

  const row = await getUserJobById(session.user.id, id);
  if (!row) {
    return noStoreJson(
      { error: "Job posting not found." },
      { status: 404 },
    );
  }

  return noStoreJson({ job: serializeJob(row) });
}

export async function PATCH(request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Invalid job ID." }, { status: 400 });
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

  const parsed = updateJobSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return noStoreJson(
      { error: firstIssue?.message ?? "Invalid update payload." },
      { status: 400 },
    );
  }

  const existing = await getUserJobById(session.user.id, id);
  if (!existing) {
    return noStoreJson(
      { error: "Job posting not found." },
      { status: 404 },
    );
  }

  const updates: Partial<typeof jobPostings.$inferInsert> = {};
  if (parsed.data.title !== undefined) {
    updates.title = parsed.data.title;
  }
  if (parsed.data.company !== undefined) {
    updates.company = parsed.data.company?.trim() || null;
  }
  if (parsed.data.location !== undefined) {
    updates.location = parsed.data.location?.trim() || null;
  }

  const db = getDb();
  const [updated] = await db
    .update(jobPostings)
    .set(updates)
    .where(
      and(eq(jobPostings.id, id), eq(jobPostings.userId, session.user.id)),
    )
    .returning();

  revalidateDashboardRoutes();
  return noStoreJson({ job: serializeJob(updated) });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Invalid job ID." }, { status: 400 });
  }

  const db = getDb();
  const [deleted] = await db
    .delete(jobPostings)
    .where(
      and(eq(jobPostings.id, id), eq(jobPostings.userId, session.user.id)),
    )
    .returning();

  if (!deleted) {
    return noStoreJson(
      { error: "Job posting not found." },
      { status: 404 },
    );
  }

  // Abort any in-flight Firecrawl scrape or Gemini extraction on this instance immediately
  cancelBackgroundTask(jobTaskKey(id));

  revalidateDashboardRoutes();

  logger.info("Job posting deleted", {
    event: "job.deleted",
    userId: session.user.id,
    jobId: id,
  });

  return noStoreJson({ deletedId: id });
}
