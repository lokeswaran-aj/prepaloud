import { z } from "zod";

export const INTERVIEW_SESSION_STATUSES = [
  "created",
  "in_progress",
  "completed",
  "failed",
] as const;
export type InterviewSessionStatus = (typeof INTERVIEW_SESSION_STATUSES)[number];

export const INTERVIEW_FEEDBACK_STATUSES = [
  "pending",
  "processing",
  "ready",
  "failed",
] as const;
export type InterviewFeedbackStatus =
  (typeof INTERVIEW_FEEDBACK_STATUSES)[number];

export const TRANSCRIPT_TURN_ROLES = ["user", "assistant"] as const;
export type TranscriptTurnRole = (typeof TRANSCRIPT_TURN_ROLES)[number];

export const AGENDA_TOPIC_KINDS = ["intro", "topic", "wrap_up"] as const;
export type AgendaTopicKind = (typeof AGENDA_TOPIC_KINDS)[number];

export const INTERVIEW_MODES = [
  "screening",
  "technical",
  "system_design",
  "behavioral",
] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

export const INTERVIEW_DIFFICULTIES = [
  "supportive",
  "standard",
  "bar_raiser",
] as const;
export type InterviewDifficulty = (typeof INTERVIEW_DIFFICULTIES)[number];

export const DEFAULT_INTERVIEW_MODE: InterviewMode = "screening";
export const DEFAULT_INTERVIEW_DIFFICULTY: InterviewDifficulty = "standard";
export const INTERVIEW_DURATION_PRESETS = [300, 600, 900] as const;

export const agendaTopicSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  kind: z.enum(AGENDA_TOPIC_KINDS),
  durationSec: z.number().int().positive(),
  focusAreas: z.array(z.string()).default([]),
  guidingQuestions: z.array(z.string()).default([]),
});

export type AgendaTopic = z.infer<typeof agendaTopicSchema>;

export const interviewAgendaSchema = z.object({
  totalDurationSec: z.number().int().positive(),
  mode: z.enum(INTERVIEW_MODES).optional(),
  difficulty: z.enum(INTERVIEW_DIFFICULTIES).optional(),
  topics: z.array(agendaTopicSchema).min(1),
});

export type InterviewAgenda = z.infer<typeof interviewAgendaSchema>;

export const transcriptTurnSchema = z.object({
  id: z.string().min(1),
  role: z.enum(TRANSCRIPT_TURN_ROLES),
  text: z.string(),
  startOffsetSec: z.number().min(0),
  endOffsetSec: z.number().min(0),
  topicId: z.string().nullable().default(null),
  interrupted: z.boolean().default(false),
});

export type TranscriptTurn = z.infer<typeof transcriptTurnSchema>;

export const sessionUsageMetricsSchema = z.object({
  turnCount: z.number().int().min(0).default(0),
  e2eLatencyP50Ms: z.number().min(0).nullable().default(null),
  e2eLatencyMeanMs: z.number().min(0).nullable().default(null),
  llmInputTokens: z.number().int().min(0).default(0),
  llmOutputTokens: z.number().int().min(0).default(0),
  ttsCharacters: z.number().int().min(0).default(0),
  ttsAudioSeconds: z.number().min(0).default(0),
  sttAudioSeconds: z.number().min(0).default(0),
});

export type SessionUsageMetrics = z.infer<typeof sessionUsageMetricsSchema>;

export const HIRE_SIGNALS = [
  "strong_yes",
  "yes",
  "lean_yes",
  "lean_no",
  "no",
] as const;
export type HireSignal = (typeof HIRE_SIGNALS)[number];

export const topicScoreSchema = z.object({
  topicId: z.string().min(1),
  title: z.string().min(1),
  score: z.number().min(0).max(10),
  notes: z.string(),
});

export type TopicScore = z.infer<typeof topicScoreSchema>;

export const coachingMomentSchema = z.object({
  turnId: z.string().nullable().default(null),
  timestampSec: z.number().min(0),
  whatYouSaid: z.string(),
  whyItFellShort: z.string(),
  howToAnswerBetter: z.string(),
});

export type CoachingMoment = z.infer<typeof coachingMomentSchema>;

export const generatedReportSchema = z.object({
  overallScore: z.number().int().min(0).max(100),
  hireSignal: z.enum(HIRE_SIGNALS),
  summary: z.string().trim().min(1),
  topicScores: z.array(topicScoreSchema).default([]),
  strengths: z.array(z.string().trim().min(1)).default([]),
  gaps: z.array(z.string().trim().min(1)).default([]),
  coachingMoments: z.array(coachingMomentSchema).default([]),
});

export type GeneratedInterviewReport = z.infer<typeof generatedReportSchema>;

export interface InterviewReportItem {
  overallScore: number | null;
  hireSignal: string | null;
  summary: string | null;
  topicScores: TopicScore[];
  strengths: string[];
  gaps: string[];
  coachingMoments: CoachingMoment[];
  usage: SessionUsageMetrics | null;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_SESSION_DURATION_SEC = 600;
export const MIN_SESSION_DURATION_SEC = 180;
export const MAX_SESSION_DURATION_SEC = 900;

export const createSessionSchema = z.object({
  resumeId: z.uuid("Select a valid resume."),
  jobId: z.uuid("Select a valid job description."),
  targetDurationSec: z
    .number()
    .int()
    .min(MIN_SESSION_DURATION_SEC)
    .max(MAX_SESSION_DURATION_SEC)
    .default(DEFAULT_SESSION_DURATION_SEC),
  mode: z.enum(INTERVIEW_MODES).default(DEFAULT_INTERVIEW_MODE),
  difficulty: z
    .enum(INTERVIEW_DIFFICULTIES)
    .default(DEFAULT_INTERVIEW_DIFFICULTY),
});

export type CreateSessionInput = z.infer<typeof createSessionSchema>;

export const completeSessionSchema = z.object({
  status: z.enum(["completed", "failed"]).default("completed"),
  endedReason: z.string().trim().min(1).max(100).default("completed"),
  actualDurationSec: z.number().int().min(0).max(7200).optional(),
  transcript: z.array(transcriptTurnSchema).default([]),
  usage: sessionUsageMetricsSchema.optional(),
});

export type CompleteSessionInput = z.infer<typeof completeSessionSchema>;

export interface SessionListItem {
  id: string;
  resumeId: string | null;
  jobId: string | null;
  resumeFileName: string;
  jobTitle: string;
  jobCompany: string | null;
  roomName: string;
  status: InterviewSessionStatus;
  feedbackStatus: InterviewFeedbackStatus;
  targetDurationSec: number;
  actualDurationSec: number | null;
  endedReason: string | null;
  agenda: InterviewAgenda;
  transcriptTurnCount: number;
  overallScore: number | null;
  hireSignal: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionDetailItem extends SessionListItem {
  transcript: TranscriptTurn[];
  recordingStorageKey: string | null;
  report: InterviewReportItem | null;
}

export interface SessionConnectionInfo {
  livekitUrl: string;
  roomName: string;
  token: string;
}
