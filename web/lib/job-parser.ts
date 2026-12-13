import { z } from "zod";
import { GoogleGenAI, Type } from "@google/genai";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { jobPostings } from "@/db/schema";
import { getGeminiEnv } from "@/lib/env";
import {
  FirecrawlScrapeError,
  scrapeJobUrlWithFirecrawl,
} from "@/lib/firecrawl";
import {
  parsedJobSchema,
  type JobSourceType,
  type ParsedJob,
} from "@/lib/job-schema";
import { logger } from "@/lib/logger";
import {
  beginBackgroundTask,
  isTaskAborted,
  jobTaskKey,
  sleepWithAbort,
} from "@/lib/parse-cancellation";

const MAX_PARSE_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [1_000, 3_000];
const MAX_PROMPT_CHARS = 40_000;

export class InvalidJobContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidJobContentError";
  }
}

const jobExtractionEnvelopeSchema = parsedJobSchema.extend({
  isJobPosting: z.boolean(),
  rejectionReason: z.string().nullable().default(null),
  title: z.string().default(""),
});

const JOB_RESPONSE_JSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isJobPosting: {
      type: Type.BOOLEAN,
      description:
        "True only if the text describes a specific job opening. False if it is an expired/closed listing ('Role no longer open', 'page doesn't exist'), a generic search directory listing many jobs, a login wall, or unrelated content.",
    },
    rejectionReason: {
      type: Type.STRING,
      nullable: true,
      description:
        "Short plain-English reason when isJobPosting is false (e.g. 'This job posting is no longer open.' or 'This link points to a job search page rather than a single role.'); null when isJobPosting is true.",
    },
    company: {
      type: Type.STRING,
      nullable: true,
      description: "Company or organization hiring for the role, if mentioned.",
    },
    title: {
      type: Type.STRING,
      description: "Clean job title (for example, Senior Backend Engineer).",
    },
    location: {
      type: Type.STRING,
      nullable: true,
      description:
        "Work location and mode if present (for example, Remote (US) or Bengaluru, Hybrid).",
    },
    seniority: {
      type: Type.STRING,
      nullable: true,
      description:
        "Role seniority level if stated or clear from the title (for example, Intern, Mid-level, Senior, Staff, Lead).",
    },
    employmentType: {
      type: Type.STRING,
      nullable: true,
      description:
        "Employment type if stated (for example, Full-time, Contract, Internship).",
    },
    compensation: {
      type: Type.STRING,
      nullable: true,
      description:
        "Exact salary or compensation range verbatim if explicitly mentioned; otherwise null.",
    },
    summary: {
      type: Type.STRING,
      nullable: true,
      description:
        "Concise 1-2 sentence plain-English overview of the role and team.",
    },
    responsibilities: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Up to 8 concise bullet points covering core day-to-day responsibilities.",
    },
    mustHaveSkills: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Deduplicated short skill, technology, or domain keywords explicitly required (2-5 words each, e.g. 'Python', 'Distributed systems', 'PostgreSQL', 'Staff-level ownership').",
    },
    niceToHaveSkills: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Deduplicated short preferred or bonus skill keywords explicitly listed as nice-to-have (2-5 words each).",
    },
    screeningTopics: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "3 to 5 concrete recruiter screening topics directly grounded in this job description that an AI interviewer should probe.",
    },
  },
  required: [
    "isJobPosting",
    "rejectionReason",
    "company",
    "title",
    "location",
    "seniority",
    "employmentType",
    "compensation",
    "summary",
    "responsibilities",
    "mustHaveSkills",
    "niceToHaveSkills",
    "screeningTopics",
  ],
  propertyOrdering: [
    "isJobPosting",
    "rejectionReason",
    "company",
    "title",
    "location",
    "seniority",
    "employmentType",
    "compensation",
    "summary",
    "responsibilities",
    "mustHaveSkills",
    "niceToHaveSkills",
    "screeningTopics",
  ],
};

const SYSTEM_INSTRUCTION = [
  "You extract structured role requirements from a job posting for an AI recruiter voice screening interviewer.",
  "Follow these rules strictly:",
  "- Return compact minified JSON with no unnecessary whitespace or indentation.",
  "- First judge whether the content is actually a single active job description. If it is an expired/404 page, a login screen, or a multi-job search directory, set `isJobPosting` to false and provide a concise `rejectionReason`.",
  "- Never fabricate company names, compensation numbers, locations, or technologies not grounded in the text.",
  "- Preserve exact currency symbols and salary bands verbatim in `compensation`; set null when not stated.",
  "- Keep `mustHaveSkills` and `niceToHaveSkills` concise, deduplicated, and clean.",
  "- Write `screeningTopics` as 3 to 5 concrete, role-specific screening focus areas grounded in the posting.",
  "- Keep arrays empty ([]) when a section is not present.",
].join("\n");

export interface ExtractStructuredJobInput {
  rawText: string;
  sourceUrl?: string | null;
  hintTitle?: string | null;
}

export async function extractStructuredJob(
  input: ExtractStructuredJobInput,
  signal?: AbortSignal,
): Promise<ParsedJob> {
  const { GEMINI_API_KEY, GEMINI_RESUME_MODEL } = getGeminiEnv();
  const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

  const clippedText =
    input.rawText.length > MAX_PROMPT_CHARS
      ? input.rawText.slice(0, MAX_PROMPT_CHARS)
      : input.rawText;

  const contextLines: string[] = [];
  if (input.sourceUrl) {
    contextLines.push(`Source URL: ${input.sourceUrl}`);
  }
  if (input.hintTitle) {
    contextLines.push(`Hint title: ${input.hintTitle}`);
  }
  const header =
    contextLines.length > 0 ? `${contextLines.join("\n")}\n\n` : "";

  const response = await ai.models.generateContent({
    model: GEMINI_RESUME_MODEL,
    contents: `${header}Extract structured job requirements from this job posting:\n\n${clippedText}`,
    config: {
      abortSignal: signal,
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.1,
      thinkingConfig: {
        thinkingBudget: 0,
      },
      responseMimeType: "application/json",
      responseJsonSchema: JOB_RESPONSE_JSON_SCHEMA,
    },
  });

  if (!response.text) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsedJson: unknown = JSON.parse(response.text);
  const envelope = jobExtractionEnvelopeSchema.parse(parsedJson);

  if (!envelope.isJobPosting) {
    const reason = envelope.rejectionReason?.trim();
    throw new InvalidJobContentError(
      reason
        ? `${reason} Paste the job description directly instead.`
        : "This link didn't point to an active job description. Paste the description directly instead.",
    );
  }

  return parsedJobSchema.parse({
    company: envelope.company,
    title: envelope.title,
    location: envelope.location,
    seniority: envelope.seniority,
    employmentType: envelope.employmentType,
    compensation: envelope.compensation,
    summary: envelope.summary,
    responsibilities: envelope.responsibilities,
    mustHaveSkills: envelope.mustHaveSkills,
    niceToHaveSkills: envelope.niceToHaveSkills,
    screeningTopics: envelope.screeningTopics,
  });
}

async function jobStillExists(jobId: string): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: jobPostings.id })
    .from(jobPostings)
    .where(eq(jobPostings.id, jobId))
    .limit(1);
  return Boolean(row);
}

export interface BackgroundJobProcessInput {
  jobId: string;
  sourceType: JobSourceType;
  sourceUrl: string | null;
  rawText: string;
  hintTitle: string | null;
}

export async function processJobInBackground(
  job: BackgroundJobProcessInput,
): Promise<void> {
  const db = getDb();
  const { signal, cleanup } = beginBackgroundTask(jobTaskKey(job.jobId));

  try {
    if (signal.aborted || !(await jobStillExists(job.jobId))) {
      logger.info("Skipping job parse because record was deleted", {
        event: "job.parse_cancelled",
        jobId: job.jobId,
        stage: "start",
      });
      return;
    }

    let rawText = job.rawText.trim();
    let hintTitle = job.hintTitle;

    // Step 1: For URL imports without cached rawText, scrape via Firecrawl Cloud
    if (job.sourceType === "url" && !rawText && job.sourceUrl) {
      let scrapeError: unknown = null;

      for (let attempt = 1; attempt <= MAX_PARSE_ATTEMPTS; attempt++) {
        if (signal.aborted || !(await jobStillExists(job.jobId))) {
          logger.info("Cancelled job scrape because record was deleted", {
            event: "job.parse_cancelled",
            jobId: job.jobId,
            stage: "before_scrape_attempt",
            attempt,
          });
          return;
        }

        try {
          const scraped = await scrapeJobUrlWithFirecrawl(job.sourceUrl, signal);
          if (signal.aborted) {
            logger.info("Discarding job scrape result after cancellation", {
              event: "job.parse_cancelled",
              jobId: job.jobId,
              stage: "after_scrape",
              attempt,
            });
            return;
          }

          rawText = scraped.markdown;
          if (scraped.pageTitle) {
            hintTitle = scraped.pageTitle;
          }

          // Persist scraped rawText immediately so reparsing later won't re-spend a Firecrawl credit
          const updated = await db
            .update(jobPostings)
            .set({
              rawText,
              ...(scraped.pageTitle
                ? { title: scraped.pageTitle.slice(0, 200) }
                : {}),
            })
            .where(eq(jobPostings.id, job.jobId))
            .returning({ id: jobPostings.id });

          if (updated.length === 0) {
            logger.info("Job was deleted during Firecrawl scrape; skipping Gemini extraction", {
              event: "job.parse_cancelled",
              jobId: job.jobId,
              stage: "after_scrape_save",
              attempt,
            });
            return;
          }

          logger.info("Job URL scraped via Firecrawl", {
            event: "job.scrape_succeeded",
            jobId: job.jobId,
            attempt,
            chars: rawText.length,
          });
          scrapeError = null;
          break;
        } catch (error) {
          if (isTaskAborted(error, signal)) {
            logger.info("Aborted in-flight Firecrawl scrape request", {
              event: "job.parse_cancelled",
              jobId: job.jobId,
              stage: "scrape_aborted",
              attempt,
            });
            return;
          }

          scrapeError = error;
          const retryable =
            error instanceof FirecrawlScrapeError ? error.retryable : true;

          logger.warn("Job URL Firecrawl scrape attempt failed", {
            event: "job.scrape_attempt_failed",
            jobId: job.jobId,
            attempt,
            retryable,
            error,
          });

          if (!retryable || attempt >= MAX_PARSE_ATTEMPTS) {
            break;
          }

          const completedSleep = await sleepWithAbort(
            RETRY_DELAYS_MS[attempt - 1] ?? 3_000,
            signal,
          );
          if (!completedSleep) {
            logger.info("Cancelled job scrape during retry backoff", {
              event: "job.parse_cancelled",
              jobId: job.jobId,
              stage: "scrape_retry_backoff",
              attempt,
            });
            return;
          }
        }
      }

      if (scrapeError || !rawText) {
        if (signal.aborted || !(await jobStillExists(job.jobId))) {
          return;
        }

        const message =
          scrapeError instanceof Error
            ? scrapeError.message.slice(0, 300)
            : "Could not scrape the job posting URL. Paste the description directly instead.";

        logger.error("Job URL Firecrawl scrape failed", {
          event: "job.scrape_failed",
          jobId: job.jobId,
          error: scrapeError,
        });

        try {
          await db
            .update(jobPostings)
            .set({
              parseStatus: "failed",
              parseError: message,
            })
            .where(eq(jobPostings.id, job.jobId));
        } catch (dbError) {
          logger.error("Failed to record job scrape failure in DB", {
            event: "job.scrape_status_update_failed",
            jobId: job.jobId,
            error: dbError,
          });
        }
        return;
      }
    }

    // Step 2: Structured extraction via Gemini with 3-attempt retry
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= MAX_PARSE_ATTEMPTS; attempt++) {
      if (signal.aborted || !(await jobStillExists(job.jobId))) {
        logger.info("Cancelled job extraction because record was deleted", {
          event: "job.parse_cancelled",
          jobId: job.jobId,
          stage: "before_extract_attempt",
          attempt,
        });
        return;
      }

      try {
        const parsedData = await extractStructuredJob(
          {
            rawText,
            sourceUrl: job.sourceUrl,
            hintTitle,
          },
          signal,
        );

        if (signal.aborted) {
          logger.info("Discarding job extraction result after cancellation", {
            event: "job.parse_cancelled",
            jobId: job.jobId,
            stage: "after_extract",
            attempt,
          });
          return;
        }

        const updated = await db
          .update(jobPostings)
          .set({
            title: parsedData.title.trim().slice(0, 200),
            company: parsedData.company?.trim().slice(0, 150) || null,
            location: parsedData.location?.trim().slice(0, 150) || null,
            parsedData,
            parseStatus: "ready",
            parseError: null,
          })
          .where(eq(jobPostings.id, job.jobId))
          .returning({ id: jobPostings.id });

        if (updated.length === 0) {
          logger.info("Job was deleted before extraction result could be saved", {
            event: "job.parse_cancelled",
            jobId: job.jobId,
            stage: "save",
            attempt,
          });
          return;
        }

        logger.info("Structured job parsing succeeded", {
          event: "job.parse_succeeded",
          jobId: job.jobId,
          attempt,
          sourceType: job.sourceType,
        });
        return;
      } catch (error) {
        if (isTaskAborted(error, signal)) {
          logger.info("Aborted in-flight Gemini job extraction request", {
            event: "job.parse_cancelled",
            jobId: job.jobId,
            stage: "extract_aborted",
            attempt,
          });
          return;
        }

        lastError = error;
        if (error instanceof InvalidJobContentError) {
          logger.info("Job posting content rejected as non-job/expired page", {
            event: "job.parse_rejected_content",
            jobId: job.jobId,
            reason: error.message,
          });
          break;
        }

        logger.warn("Structured job parsing attempt failed", {
          event: "job.parse_attempt_failed",
          jobId: job.jobId,
          attempt,
          maxAttempts: MAX_PARSE_ATTEMPTS,
          error,
        });

        if (attempt < MAX_PARSE_ATTEMPTS) {
          const completedSleep = await sleepWithAbort(
            RETRY_DELAYS_MS[attempt - 1] ?? 3_000,
            signal,
          );
          if (!completedSleep) {
            logger.info("Cancelled job extraction during retry backoff", {
              event: "job.parse_cancelled",
              jobId: job.jobId,
              stage: "extract_retry_backoff",
              attempt,
            });
            return;
          }
        }
      }
    }

    if (signal.aborted || !(await jobStillExists(job.jobId))) {
      logger.info("Cancelled job failure update because record was deleted", {
        event: "job.parse_cancelled",
        jobId: job.jobId,
        stage: "before_fail_status",
      });
      return;
    }

    const message =
      lastError instanceof Error
        ? lastError.message.slice(0, 300)
        : "Couldn't read this job posting. Try again or paste the description directly.";

    logger.error("Structured job parsing exhausted all retries", {
      event: "job.parse_failed",
      jobId: job.jobId,
      attempts: MAX_PARSE_ATTEMPTS,
      error: lastError,
    });

    try {
      await db
        .update(jobPostings)
        .set({
          parseStatus: "failed",
          parseError: message,
        })
        .where(eq(jobPostings.id, job.jobId));
    } catch (dbError) {
      logger.error("Failed to record job parse failure in DB", {
        event: "job.parse_status_update_failed",
        jobId: job.jobId,
        error: dbError,
      });
    }
  } finally {
    cleanup();
  }
}
