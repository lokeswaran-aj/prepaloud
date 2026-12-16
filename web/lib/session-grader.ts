import { GoogleGenAI, Type } from "@google/genai";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  interviewReports,
  interviewSessions,
  interviewTranscriptTurns,
  jobPostings,
  resumes,
} from "@/db/schema";
import { revalidateDashboardRoutes } from "@/lib/api-response";
import { getGeminiEnv } from "@/lib/env";
import type { ParsedJob } from "@/lib/job-schema";
import { logger } from "@/lib/logger";
import {
  beginBackgroundTask,
  isTaskAborted,
  sessionGradeTaskKey,
  sleepWithAbort,
} from "@/lib/parse-cancellation";
import type { ParsedResume } from "@/lib/resume-schema";
import {
  DEFAULT_INTERVIEW_DIFFICULTY,
  DEFAULT_INTERVIEW_MODE,
  generatedReportSchema,
  HIRE_SIGNALS,
  type GeneratedInterviewReport,
  type InterviewAgenda,
  type InterviewDifficulty,
  type InterviewMode,
  type TranscriptTurn,
} from "@/lib/session-schema";

const MAX_GRADE_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [1_000, 3_000];

const GRADING_RESPONSE_JSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    overallScore: {
      type: Type.INTEGER,
      description:
        "Overall screening score from 0 to 100 based on role fit, technical depth, specificity, and communication clarity.",
    },
    hireSignal: {
      type: Type.STRING,
      enum: [...HIRE_SIGNALS],
      description:
        "Hiring recommendation for advancing this candidate based on performance in this interview round.",
    },
    summary: {
      type: Type.STRING,
      description:
        "2 to 3 crisp sentences summarizing overall performance, role fit, and the biggest lever to improve before the next round.",
    },
    topicScores: {
      type: Type.ARRAY,
      description:
        "One score entry per agenda topic that was covered or planned, using the exact topicId and title provided.",
      items: {
        type: Type.OBJECT,
        properties: {
          topicId: { type: Type.STRING },
          title: { type: Type.STRING },
          score: {
            type: Type.NUMBER,
            description: "Topic score from 0 to 10 (one decimal place max).",
          },
          notes: {
            type: Type.STRING,
            description:
              "1 to 2 direct sentences explaining what went well or what was missing on this topic.",
          },
        },
        required: ["topicId", "title", "score", "notes"],
        propertyOrdering: ["topicId", "title", "score", "notes"],
      },
    },
    strengths: {
      type: Type.ARRAY,
      description:
        "2 to 4 concrete strengths observed in the candidate's actual answers.",
      items: { type: Type.STRING },
    },
    gaps: {
      type: Type.ARRAY,
      description:
        "2 to 4 concrete gaps, missed depth, or unverified claims relative to the job requirements.",
      items: { type: Type.STRING },
    },
    coachingMoments: {
      type: Type.ARRAY,
      description:
        "2 to 4 specific moments from candidate turns where a stronger, sharper, or more quantified answer would have raised the hiring signal.",
      items: {
        type: Type.OBJECT,
        properties: {
          turnId: {
            type: Type.STRING,
            nullable: true,
            description:
              "Exact turnId from the transcript for the candidate turn being coached, or null if spanning multiple turns.",
          },
          timestampSec: {
            type: Type.NUMBER,
            description:
              "Start timestamp in seconds of the referenced candidate turn.",
          },
          whatYouSaid: {
            type: Type.STRING,
            description:
              "Short quote or faithful summary of what the candidate actually said.",
          },
          whyItFellShort: {
            type: Type.STRING,
            description:
              "Plain, constructive explanation of why a recruiter or hiring manager would want more.",
          },
          howToAnswerBetter: {
            type: Type.STRING,
            description:
              "Concrete example rewrite grounded in the candidate's real resume and target role.",
          },
        },
        required: [
          "turnId",
          "timestampSec",
          "whatYouSaid",
          "whyItFellShort",
          "howToAnswerBetter",
        ],
        propertyOrdering: [
          "turnId",
          "timestampSec",
          "whatYouSaid",
          "whyItFellShort",
          "howToAnswerBetter",
        ],
      },
    },
  },
  required: [
    "overallScore",
    "hireSignal",
    "summary",
    "topicScores",
    "strengths",
    "gaps",
    "coachingMoments",
  ],
  propertyOrdering: [
    "overallScore",
    "hireSignal",
    "summary",
    "topicScores",
    "strengths",
    "gaps",
    "coachingMoments",
  ],
};

const GRADING_SYSTEM_INSTRUCTION = [
  "You are a calibrated senior technical interviewer evaluating a completed mock interview for PrepAloud.",
  "Your feedback must be direct, specific, evidence-backed, and genuinely helpful to the candidate.",
  "Follow these rules strictly:",
  "- Return compact minified JSON matching the schema.",
  "- Base every score, strength, gap, and coaching moment strictly on what was actually said in the transcript compared against the job description and resume.",
  "- Never fabricate projects, metrics, or quotes that are not present in the transcript or resume.",
  "- If the interview ended early or a planned agenda topic was not reached, note that plainly in topicScores (score 0 if untouched) and factor incomplete coverage fairly into overallScore and hireSignal.",
  "- Reference exact candidate `turnId` values and `startOffsetSec` timestamps from the transcript in `coachingMoments`.",
  "- Write in clear, plain English — direct second person ('you') for coaching moments, concise and free of corporate filler.",
].join("\n");

export interface GradeSessionInput {
  jobTitle: string;
  jobCompany: string | null;
  targetDurationSec: number;
  actualDurationSec: number | null;
  endedReason: string | null;
  agenda: InterviewAgenda;
  parsedResume: ParsedResume | null;
  parsedJob: ParsedJob | null;
  turns: TranscriptTurn[];
}

function describeModeRubric(
  mode: InterviewMode,
  difficulty: InterviewDifficulty,
): string {
  const modeFocus = (() => {
    switch (mode) {
      case "technical":
        return "Technical deep-dive round: evaluate concrete engineering depth, implementation trade-offs, debugging rigor, and performance/bottleneck awareness.";
      case "system_design":
        return "System design round: evaluate requirements clarification, API & data modeling, architecture trade-offs, scaling/bottleneck analysis, and failure-mode handling.";
      case "behavioral":
        return "Behavioral (STAR) round: evaluate story clarity (Situation, Task, Action, Result), explicit personal ownership ('I' vs 'we'), conflict/ambiguity navigation, and measurable outcomes.";
      case "screening":
      default:
        return "Recruiter & technical screening round: evaluate role fit, technical breadth grounded in the resume, clarity, and readiness for next-stage interviews.";
    }
  })();

  const barNote =
    difficulty === "bar_raiser"
      ? "Calibrate against a strict bar-raiser standard — penalize vague claims, unverified numbers, or skipped edge cases."
      : difficulty === "supportive"
        ? "Calibrate fairly for a warm practice session while still giving honest, specific guidance on what to strengthen."
        : "Calibrate against a realistic senior hiring bar.";

  return `${modeFocus} ${barNote}`;
}

function buildGradingPrompt(input: GradeSessionInput): string {
  const roleLabel = input.jobCompany
    ? `${input.jobTitle} at ${input.jobCompany}`
    : input.jobTitle;
  const mode = input.agenda?.mode ?? DEFAULT_INTERVIEW_MODE;
  const difficulty = input.agenda?.difficulty ?? DEFAULT_INTERVIEW_DIFFICULTY;

  const agendaLines = (input.agenda?.topics ?? []).map(
    (topic, idx) =>
      `${idx + 1}. topicId="${topic.id}" | title="${topic.title}" | planned=${topic.durationSec}s | focus=${(topic.focusAreas ?? []).join("; ") || "general"}`,
  );

  const transcriptLines = input.turns.map((turn) => {
    const speaker = turn.role === "assistant" ? "Alex (Interviewer)" : "Candidate";
    const topicPart = turn.topicId ? ` topicId="${turn.topicId}"` : "";
    return `[turnId="${turn.id}" t=${turn.startOffsetSec.toFixed(1)}s${topicPart}] ${speaker}: ${turn.text}`;
  });

  const sections = [
    `Target role: ${roleLabel}`,
    `Interview format: mode=${mode} | difficulty=${difficulty}`,
    `Evaluation rubric: ${describeModeRubric(mode, difficulty)}`,
    `Call duration: ${input.actualDurationSec ?? 0}s actual / ${input.targetDurationSec}s planned (endedReason=${input.endedReason ?? "completed"})`,
    "",
    "Planned agenda topics:",
    ...agendaLines,
  ];

  if (input.parsedJob) {
    sections.push(
      "",
      "Job description context (JSON):",
      JSON.stringify({
        title: input.parsedJob.title,
        company: input.parsedJob.company ?? null,
        seniority: input.parsedJob.seniority ?? null,
        mustHaveSkills: input.parsedJob.mustHaveSkills ?? [],
        niceToHaveSkills: input.parsedJob.niceToHaveSkills ?? [],
        responsibilities: (input.parsedJob.responsibilities ?? []).slice(0, 6),
        screeningTopics: input.parsedJob.screeningTopics ?? [],
      }),
    );
  }

  if (input.parsedResume) {
    sections.push(
      "",
      "Candidate resume context (JSON):",
      JSON.stringify({
        name: input.parsedResume.name ?? null,
        skills: (input.parsedResume.skills ?? []).slice(0, 20),
        experience: (input.parsedResume.experience ?? [])
          .slice(0, 4)
          .map((e) => ({
            company: e.company,
            role: e.role,
            highlights: (e.highlights ?? []).slice(0, 3),
          })),
        projects: (input.parsedResume.projects ?? [])
          .slice(0, 3)
          .map((p) => ({
            name: p.name,
            technologies: p.technologies ?? [],
            highlights: (p.highlights ?? []).slice(0, 2),
          })),
      }),
    );
  }

  sections.push("", "Interview transcript:", ...transcriptLines);

  return sections.join("\n");
}

function sanitizeGeneratedReport(
  raw: GeneratedInterviewReport,
  turns: TranscriptTurn[],
): GeneratedInterviewReport {
  const turnById = new Map(turns.map((t) => [t.id, t]));
  const userTurns = turns.filter((t) => t.role === "user");

  const topicScores = raw.topicScores.map((ts) => ({
    topicId: ts.topicId,
    title: ts.title,
    score: Math.round(Math.min(10, Math.max(0, ts.score)) * 10) / 10,
    notes: ts.notes.trim(),
  }));

  const coachingMoments = raw.coachingMoments.map((moment) => {
    const matched = moment.turnId ? turnById.get(moment.turnId) : undefined;
    if (matched) {
      return {
        ...moment,
        turnId: matched.id,
        timestampSec: matched.startOffsetSec,
      };
    }

    // If the model emitted an unrecognized ID, snap to the nearest user turn by timestamp when close.
    let nearest: TranscriptTurn | null = null;
    let bestDelta = Infinity;
    for (const candidate of userTurns) {
      const delta = Math.abs(candidate.startOffsetSec - moment.timestampSec);
      if (delta < bestDelta) {
        bestDelta = delta;
        nearest = candidate;
      }
    }

    return {
      ...moment,
      turnId: nearest && bestDelta <= 15 ? nearest.id : null,
      timestampSec: Math.max(0, moment.timestampSec),
    };
  });

  coachingMoments.sort((a, b) => a.timestampSec - b.timestampSec);

  return {
    overallScore: Math.round(Math.min(100, Math.max(0, raw.overallScore))),
    hireSignal: raw.hireSignal,
    summary: raw.summary.trim(),
    topicScores,
    strengths: raw.strengths.map((s) => s.trim()).filter(Boolean),
    gaps: raw.gaps.map((g) => g.trim()).filter(Boolean),
    coachingMoments,
  };
}

export async function generateInterviewReport(
  input: GradeSessionInput,
  signal?: AbortSignal,
): Promise<GeneratedInterviewReport> {
  const { GEMINI_API_KEY, GEMINI_RESUME_MODEL } = getGeminiEnv();
  const model = process.env.GEMINI_GRADING_MODEL?.trim() || GEMINI_RESUME_MODEL;
  const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

  const response = await ai.models.generateContent({
    model,
    contents: buildGradingPrompt(input),
    config: {
      abortSignal: signal,
      systemInstruction: GRADING_SYSTEM_INSTRUCTION,
      temperature: 0.2,
      responseMimeType: "application/json",
      responseJsonSchema: GRADING_RESPONSE_JSON_SCHEMA,
    },
  });

  if (!response.text) {
    throw new Error("Gemini returned an empty grading response.");
  }

  const parsedJson: unknown = JSON.parse(response.text);
  const validated = generatedReportSchema.parse(parsedJson);
  return sanitizeGeneratedReport(validated, input.turns);
}

async function sessionStillExists(sessionId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: interviewSessions.id })
    .from(interviewSessions)
    .where(eq(interviewSessions.id, sessionId))
    .limit(1);
  return Boolean(row);
}

export async function gradeInterviewSessionInBackground(
  sessionId: string,
): Promise<void> {
  const db = getDb();
  const { signal, cleanup } = beginBackgroundTask(
    sessionGradeTaskKey(sessionId),
  );

  try {
    if (signal.aborted || !(await sessionStillExists(sessionId))) {
      return;
    }

    const [sessionRow] = await db
      .select()
      .from(interviewSessions)
      .where(eq(interviewSessions.id, sessionId))
      .limit(1);

    if (!sessionRow) {
      return;
    }

    const [turnRows, resumeRow, jobRow] = await Promise.all([
      db
        .select()
        .from(interviewTranscriptTurns)
        .where(eq(interviewTranscriptTurns.sessionId, sessionId))
        .orderBy(asc(interviewTranscriptTurns.seq)),
      sessionRow.resumeId
        ? db
            .select({ parsedData: resumes.parsedData })
            .from(resumes)
            .where(eq(resumes.id, sessionRow.resumeId))
            .limit(1)
            .then((rows) => rows[0] ?? null)
        : Promise.resolve(null),
      sessionRow.jobId
        ? db
            .select({ parsedData: jobPostings.parsedData })
            .from(jobPostings)
            .where(eq(jobPostings.id, sessionRow.jobId))
            .limit(1)
            .then((rows) => rows[0] ?? null)
        : Promise.resolve(null),
    ]);

    const turns: TranscriptTurn[] = turnRows.map((row) => ({
      id: row.externalId,
      role: row.role,
      text: row.text,
      startOffsetSec: row.startOffsetSec,
      endOffsetSec: row.endOffsetSec,
      topicId: row.topicId,
      interrupted: row.interrupted,
    }));

    const hasUserTurns = turns.some(
      (turn) => turn.role === "user" && turn.text.trim().length > 0,
    );
    if (!hasUserTurns) {
      await db
        .update(interviewSessions)
        .set({ feedbackStatus: "pending" })
        .where(eq(interviewSessions.id, sessionId));
      revalidateDashboardRoutes();
      logger.info("Skipped grading because session has no candidate turns", {
        event: "session.grade_skipped_empty",
        sessionId,
      });
      return;
    }

    let lastError: unknown = null;

    for (let attempt = 1; attempt <= MAX_GRADE_ATTEMPTS; attempt++) {
      if (signal.aborted || !(await sessionStillExists(sessionId))) {
        logger.info("Cancelled session grading because session was deleted", {
          event: "session.grade_cancelled",
          sessionId,
          attempt,
        });
        return;
      }

      try {
        const graded = await generateInterviewReport(
          {
            jobTitle: sessionRow.jobTitle,
            jobCompany: sessionRow.jobCompany,
            targetDurationSec: sessionRow.targetDurationSec,
            actualDurationSec: sessionRow.actualDurationSec,
            endedReason: sessionRow.endedReason,
            agenda: sessionRow.agenda,
            parsedResume: resumeRow?.parsedData ?? null,
            parsedJob: jobRow?.parsedData ?? null,
            turns,
          },
          signal,
        );

        if (signal.aborted) {
          return;
        }

        const now = new Date();
        let saved = false;
        await db.transaction(async (tx) => {
          const updated = await tx
            .update(interviewSessions)
            .set({ feedbackStatus: "ready" })
            .where(eq(interviewSessions.id, sessionId))
            .returning({ id: interviewSessions.id });

          if (updated.length === 0) {
            return;
          }

          await tx
            .insert(interviewReports)
            .values({
              sessionId,
              overallScore: graded.overallScore,
              hireSignal: graded.hireSignal,
              summary: graded.summary,
              topicScores: graded.topicScores,
              strengths: graded.strengths,
              gaps: graded.gaps,
              coachingMoments: graded.coachingMoments,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: interviewReports.sessionId,
              set: {
                overallScore: graded.overallScore,
                hireSignal: graded.hireSignal,
                summary: graded.summary,
                topicScores: graded.topicScores,
                strengths: graded.strengths,
                gaps: graded.gaps,
                coachingMoments: graded.coachingMoments,
                updatedAt: now,
              },
            });

          saved = true;
        });

        if (!saved) {
          return;
        }

        revalidateDashboardRoutes();
        logger.info("Interview session graded successfully", {
          event: "session.graded",
          sessionId,
          overallScore: graded.overallScore,
          hireSignal: graded.hireSignal,
          coachingMoments: graded.coachingMoments.length,
          attempt,
        });
        return;
      } catch (error) {
        if (isTaskAborted(error, signal)) {
          logger.info("Session grading aborted", {
            event: "session.grade_cancelled",
            sessionId,
            attempt,
          });
          return;
        }

        lastError = error;
        logger.warn("Session grading attempt failed", {
          event: "session.grade_attempt_failed",
          sessionId,
          attempt,
          error: error instanceof Error ? error.message : String(error),
        });

        if (attempt < MAX_GRADE_ATTEMPTS) {
          const delay = RETRY_DELAYS_MS[attempt - 1] ?? 3_000;
          const slept = await sleepWithAbort(delay, signal);
          if (!slept) return;
        }
      }
    }

    if (signal.aborted || !(await sessionStillExists(sessionId))) {
      return;
    }

    await db
      .update(interviewSessions)
      .set({ feedbackStatus: "failed" })
      .where(eq(interviewSessions.id, sessionId));
    revalidateDashboardRoutes();

    logger.error("Interview session grading failed after retries", {
      event: "session.grade_failed",
      sessionId,
      error: lastError instanceof Error ? lastError.message : String(lastError),
    });
  } finally {
    cleanup();
  }
}
