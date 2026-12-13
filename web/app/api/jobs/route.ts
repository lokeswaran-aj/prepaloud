import { after } from "next/server";
import { getDb } from "@/db";
import { jobPostings } from "@/db/schema";
import { noStoreJson, revalidateDashboardRoutes } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { getFirecrawlEnv } from "@/lib/env";
import {
  deriveFallbackTitleFromUrl,
  JobUrlValidationError,
  validatePublicJobUrl,
} from "@/lib/firecrawl";
import { processJobInBackground } from "@/lib/job-parser";
import { createJobSchema } from "@/lib/job-schema";
import { listUserJobs, serializeJob } from "@/lib/jobs";
import { logger } from "@/lib/logger";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  const jobs = await listUserJobs(session.user.id);
  return noStoreJson({ jobs });
}

export async function POST(request: Request) {
  const session = await getServerSession();
  if (!session) {
    return noStoreJson({ error: "Unauthorized" }, { status: 401 });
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

  const parsed = createJobSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return noStoreJson(
      { error: firstIssue?.message ?? "Invalid job posting input." },
      { status: 400 },
    );
  }

  const input = parsed.data;
  let sourceUrl: string | null = null;
  let initialTitle: string;
  let initialCompany: string | null = null;
  let rawText = "";

  if (input.sourceType === "url") {
    try {
      const validated = validatePublicJobUrl(input.url);
      sourceUrl = validated.toString();
      initialTitle = deriveFallbackTitleFromUrl(validated);
    } catch (error) {
      const message =
        error instanceof JobUrlValidationError
          ? error.message
          : "Enter a valid public job posting URL.";
      return noStoreJson({ error: message }, { status: 400 });
    }

    // Fail fast if Firecrawl Cloud API key is missing in the environment
    try {
      getFirecrawlEnv();
    } catch {
      logger.error("FIRECRAWL_API_KEY is not configured", {
        event: "job.firecrawl_not_configured",
        userId: session.user.id,
      });
      return noStoreJson(
        {
          error:
            "Job link import is not configured right now. Paste the job description directly instead.",
        },
        { status: 503 },
      );
    }
  } else {
    rawText = input.rawText;
    initialCompany = input.company?.trim() || null;
    initialTitle = input.title?.trim() || "Untitled role";
  }

  const db = getDb();

  let created;
  try {
    [created] = await db
      .insert(jobPostings)
      .values({
        userId: session.user.id,
        sourceType: input.sourceType,
        sourceUrl,
        title: initialTitle,
        company: initialCompany,
        rawText,
        parseStatus: "processing",
      })
      .returning();
  } catch (error) {
    logger.error("Failed to create job posting record", {
      event: "job.create_db_failed",
      userId: session.user.id,
      error,
    });
    return noStoreJson(
      { error: "Unable to save your job posting. Try again." },
      { status: 500 },
    );
  }

  revalidateDashboardRoutes();

  logger.info("Job posting saved; background parsing scheduled", {
    event: "job.created",
    userId: session.user.id,
    jobId: created.id,
    sourceType: created.sourceType,
  });

  after(() =>
    processJobInBackground({
      jobId: created.id,
      sourceType: created.sourceType,
      sourceUrl: created.sourceUrl,
      rawText: created.rawText,
      hintTitle:
        input.sourceType === "manual" && input.title?.trim()
          ? input.title.trim()
          : null,
    }),
  );

  return noStoreJson({ job: serializeJob(created) }, { status: 201 });
}
