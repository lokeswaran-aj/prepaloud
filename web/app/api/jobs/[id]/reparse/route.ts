import { and, eq } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { jobPostings } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { getFirecrawlEnv } from "@/lib/env";
import { processJobInBackground } from "@/lib/job-parser";
import { getUserJobById, serializeJob } from "@/lib/jobs";

const idParamSchema = z.uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idParamSchema.safeParse(id).success) {
    return noStoreJson({ error: "Invalid job ID." }, { status: 400 });
  }

  const existing = await getUserJobById(session.user.id, id);
  if (!existing) {
    return noStoreJson(
      { error: "Job posting not found." },
      { status: 404 },
    );
  }

  // Only require Firecrawl key if we still need to scrape the URL
  if (existing.sourceType === "url" && !existing.rawText.trim()) {
    try {
      getFirecrawlEnv();
    } catch {
      return noStoreJson(
        {
          error:
            "Job link import is not configured right now. Paste the job description directly instead.",
        },
        { status: 503 },
      );
    }
  }

  const db = getDb();
  const [updated] = await db
    .update(jobPostings)
    .set({
      parseStatus: "processing",
      parseError: null,
    })
    .where(
      and(eq(jobPostings.id, id), eq(jobPostings.userId, session.user.id)),
    )
    .returning();

  revalidateDashboardRoutes();

  after(() =>
    processJobInBackground({
      jobId: updated.id,
      sourceType: updated.sourceType,
      sourceUrl: updated.sourceUrl,
      rawText: updated.rawText,
      hintTitle: updated.title,
    }),
  );

  return noStoreJson({ job: serializeJob(updated) }, { status: 202 });
}
