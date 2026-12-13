import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { jobPostings } from "@/db/schema";
import { getServerSession } from "@/lib/auth-session";
import { updateJobSchema } from "@/lib/job-schema";
import { getUserJobById, serializeJob } from "@/lib/jobs";
import { logger } from "@/lib/logger";

const idParamSchema = z.uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid job ID." }, { status: 400 });
  }

  const row = await getUserJobById(session.user.id, id);
  if (!row) {
    return NextResponse.json(
      { error: "Job posting not found." },
      { status: 404 },
    );
  }

  return NextResponse.json({ job: serializeJob(row) });
}

export async function PATCH(request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid job ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const parsed = updateJobSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      { error: firstIssue?.message ?? "Invalid update payload." },
      { status: 400 },
    );
  }

  const existing = await getUserJobById(session.user.id, id);
  if (!existing) {
    return NextResponse.json(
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

  return NextResponse.json({ job: serializeJob(updated) });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid job ID." }, { status: 400 });
  }

  const db = getDb();
  const [deleted] = await db
    .delete(jobPostings)
    .where(
      and(eq(jobPostings.id, id), eq(jobPostings.userId, session.user.id)),
    )
    .returning();

  if (!deleted) {
    return NextResponse.json(
      { error: "Job posting not found." },
      { status: 404 },
    );
  }

  logger.info("Job posting deleted", {
    event: "job.deleted",
    userId: session.user.id,
    jobId: id,
  });

  return NextResponse.json({ deletedId: id });
}
