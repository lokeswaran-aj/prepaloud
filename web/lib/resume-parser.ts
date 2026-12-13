import { GoogleGenAI, Type } from "@google/genai";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { resumes } from "@/db/schema";
import { getGeminiEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import {
  beginBackgroundTask,
  isTaskAborted,
  resumeTaskKey,
  sleepWithAbort,
} from "@/lib/parse-cancellation";
import {
  parsedResumeSchema,
  type ParsedResume,
} from "@/lib/resume-schema";
import { downloadResumeObject } from "@/lib/storage";

const MAX_PARSE_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [1_000, 3_000];

const RESUME_RESPONSE_JSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: {
      type: Type.STRING,
      nullable: true,
      description: "Full name of the candidate if present on the resume.",
    },
    experience: {
      type: Type.ARRAY,
      description:
        "Work experience entries ordered most recent first, each with company, role, dates, location, and bullet points.",
      items: {
        type: Type.OBJECT,
        properties: {
          company: { type: Type.STRING },
          role: { type: Type.STRING },
          startDate: { type: Type.STRING, nullable: true },
          endDate: { type: Type.STRING, nullable: true },
          location: { type: Type.STRING, nullable: true },
          highlights: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              "Concise bullet points describing responsibilities and impact under this company.",
          },
        },
        required: [
          "company",
          "role",
          "startDate",
          "endDate",
          "location",
          "highlights",
        ],
        propertyOrdering: [
          "company",
          "role",
          "startDate",
          "endDate",
          "location",
          "highlights",
        ],
      },
    },
    projects: {
      type: Type.ARRAY,
      description: "Notable personal, academic, or open-source projects.",
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          description: { type: Type.STRING, nullable: true },
          technologies: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          highlights: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ["name", "description", "technologies", "highlights"],
        propertyOrdering: ["name", "description", "technologies", "highlights"],
      },
    },
    achievements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Awards, honors, competition placements, or key recognitions including dates when shown.",
    },
    skills: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Individual technical and domain skills deduplicated into clean items.",
    },
    summary: {
      type: Type.STRING,
      nullable: true,
      description:
        "Professional summary or objective section if explicitly written on the resume; null if absent.",
    },
    education: {
      type: Type.ARRAY,
      description: "Degrees, universities, or formal education.",
      items: {
        type: Type.OBJECT,
        properties: {
          institution: { type: Type.STRING },
          degree: { type: Type.STRING, nullable: true },
          field: { type: Type.STRING, nullable: true },
          graduationDate: { type: Type.STRING, nullable: true },
        },
        required: ["institution", "degree", "field", "graduationDate"],
        propertyOrdering: ["institution", "degree", "field", "graduationDate"],
      },
    },
    otherDetails: {
      type: Type.ARRAY,
      description:
        "Any other notable details from the resume such as certifications, publications, languages, volunteering, contact info, or portfolio links.",
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.STRING },
        },
        required: ["label", "value"],
        propertyOrdering: ["label", "value"],
      },
    },
  },
  required: [
    "name",
    "experience",
    "projects",
    "achievements",
    "skills",
    "summary",
    "education",
    "otherDetails",
  ],
  propertyOrdering: [
    "name",
    "experience",
    "projects",
    "achievements",
    "skills",
    "summary",
    "education",
    "otherDetails",
  ],
};

const SYSTEM_INSTRUCTION = [
  "You extract structured data from a candidate resume for an AI mock interviewer.",
  "Follow these rules strictly:",
  "- Return compact minified JSON with no unnecessary whitespace or indentation.",
  "- Never fabricate companies, metrics, dates, or skills that are not present in the resume.",
  "- Preserve exact currency symbols, concrete metrics, dates, and technical details in highlights and achievements.",
  "- Only populate `summary` if the resume explicitly includes a summary/about/objective section; otherwise set it to null.",
  "- Put certifications, languages, contact links (GitHub/LinkedIn/portfolio), publications, or locations into `otherDetails`.",
  "- Keep arrays empty ([]) when a section is not present.",
].join("\n");

export interface ExtractStructuredResumeInput {
  mimeType: string;
  rawText: string;
  pdfBuffer?: Buffer;
}

export async function extractStructuredResume(
  input: ExtractStructuredResumeInput,
  signal?: AbortSignal,
): Promise<ParsedResume> {
  const { GEMINI_API_KEY, GEMINI_RESUME_MODEL } = getGeminiEnv();
  const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

  const usePdfDirect =
    input.mimeType === "application/pdf" &&
    input.pdfBuffer &&
    input.pdfBuffer.byteLength > 0;

  const contents = usePdfDirect
    ? [
        {
          inlineData: {
            mimeType: "application/pdf",
            data: input.pdfBuffer!.toString("base64"),
          },
        },
        "Extract structured resume information from this PDF document.",
      ]
    : `Extract structured resume information from the following text:\n\n${input.rawText}`;

  const response = await ai.models.generateContent({
    model: GEMINI_RESUME_MODEL,
    contents,
    config: {
      abortSignal: signal,
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.1,
      thinkingConfig: {
        thinkingBudget: 0,
      },
      responseMimeType: "application/json",
      responseJsonSchema: RESUME_RESPONSE_JSON_SCHEMA,
    },
  });

  if (!response.text) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsedJson: unknown = JSON.parse(response.text);
  return parsedResumeSchema.parse(parsedJson);
}

async function resumeStillExists(resumeId: string): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: resumes.id })
    .from(resumes)
    .where(eq(resumes.id, resumeId))
    .limit(1);
  return Boolean(row);
}

export interface BackgroundResumeParseJob {
  resumeId: string;
  mimeType: string;
  rawText: string;
  storageKey: string;
  pdfBuffer?: Buffer;
}

export async function parseResumeInBackground(
  job: BackgroundResumeParseJob,
): Promise<void> {
  const db = getDb();
  const { signal, cleanup } = beginBackgroundTask(resumeTaskKey(job.resumeId));

  try {
    if (signal.aborted || !(await resumeStillExists(job.resumeId))) {
      logger.info("Skipping resume parse because record was deleted", {
        event: "resume.parse_cancelled",
        resumeId: job.resumeId,
        stage: "start",
      });
      return;
    }

    let pdfBuffer = job.pdfBuffer;
    if (job.mimeType === "application/pdf" && !pdfBuffer) {
      try {
        pdfBuffer = await downloadResumeObject(job.storageKey);
      } catch (downloadError) {
        if (signal.aborted || !(await resumeStillExists(job.resumeId))) {
          logger.info("Cancelled resume parse after record deletion", {
            event: "resume.parse_cancelled",
            resumeId: job.resumeId,
            stage: "download",
          });
          return;
        }
        logger.warn(
          "Could not download PDF for re-parsing; falling back to rawText",
          {
            event: "resume.reparse_pdf_download_failed",
            resumeId: job.resumeId,
            error: downloadError,
          },
        );
      }
    }

    let lastError: unknown = null;

    for (let attempt = 1; attempt <= MAX_PARSE_ATTEMPTS; attempt++) {
      if (signal.aborted || !(await resumeStillExists(job.resumeId))) {
        logger.info("Cancelled resume parse because record was deleted", {
          event: "resume.parse_cancelled",
          resumeId: job.resumeId,
          stage: "before_attempt",
          attempt,
        });
        return;
      }

      try {
        const parsedData = await extractStructuredResume(
          {
            mimeType: job.mimeType,
            rawText: job.rawText,
            pdfBuffer,
          },
          signal,
        );

        if (signal.aborted) {
          logger.info("Discarding resume parse result after cancellation", {
            event: "resume.parse_cancelled",
            resumeId: job.resumeId,
            stage: "after_extract",
            attempt,
          });
          return;
        }

        const updated = await db
          .update(resumes)
          .set({
            parsedData,
            parseStatus: "ready",
            parseError: null,
          })
          .where(eq(resumes.id, job.resumeId))
          .returning({ id: resumes.id });

        if (updated.length === 0) {
          logger.info("Resume was deleted before parse result could be saved", {
            event: "resume.parse_cancelled",
            resumeId: job.resumeId,
            stage: "save",
            attempt,
          });
          return;
        }

        logger.info("Structured resume parsing succeeded", {
          event: "resume.parse_succeeded",
          resumeId: job.resumeId,
          attempt,
          mode: pdfBuffer ? "pdf" : "text",
        });
        return;
      } catch (error) {
        if (isTaskAborted(error, signal)) {
          logger.info("Aborted in-flight resume parse request", {
            event: "resume.parse_cancelled",
            resumeId: job.resumeId,
            stage: "extract_aborted",
            attempt,
          });
          return;
        }

        lastError = error;
        logger.warn("Structured resume parsing attempt failed", {
          event: "resume.parse_attempt_failed",
          resumeId: job.resumeId,
          attempt,
          maxAttempts: MAX_PARSE_ATTEMPTS,
          error,
        });

        if (attempt < MAX_PARSE_ATTEMPTS) {
          const delayMs = RETRY_DELAYS_MS[attempt - 1] ?? 3_000;
          const completedSleep = await sleepWithAbort(delayMs, signal);
          if (!completedSleep) {
            logger.info("Cancelled resume parse during retry backoff", {
              event: "resume.parse_cancelled",
              resumeId: job.resumeId,
              stage: "retry_backoff",
              attempt,
            });
            return;
          }
        }
      }
    }

    if (signal.aborted || !(await resumeStillExists(job.resumeId))) {
      logger.info("Cancelled resume failure update because record was deleted", {
        event: "resume.parse_cancelled",
        resumeId: job.resumeId,
        stage: "before_fail_status",
      });
      return;
    }

    const message =
      lastError instanceof Error
        ? lastError.message.slice(0, 300)
        : "Failed to parse resume with Gemini.";

    logger.error("Structured resume parsing exhausted all retries", {
      event: "resume.parse_failed",
      resumeId: job.resumeId,
      attempts: MAX_PARSE_ATTEMPTS,
      error: lastError,
    });

    try {
      await db
        .update(resumes)
        .set({
          parseStatus: "failed",
          parseError: message,
        })
        .where(eq(resumes.id, job.resumeId));
    } catch (dbError) {
      logger.error("Failed to record resume parse failure in DB", {
        event: "resume.parse_status_update_failed",
        resumeId: job.resumeId,
        error: dbError,
      });
    }
  } finally {
    cleanup();
  }
}
