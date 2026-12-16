import type {
  InterviewDifficulty,
  InterviewFeedbackStatus,
  InterviewMode,
  InterviewSessionStatus,
  SessionConnectionInfo,
} from "@/lib/session-schema";

export interface SessionLaunchHandoff {
  connection: SessionConnectionInfo;
  micDeviceId?: string;
  speakerDeviceId?: string;
}

const STORAGE_PREFIX = "prepaloud:session-handoff:";

export function saveSessionHandoff(
  sessionId: string,
  handoff: SessionLaunchHandoff,
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${STORAGE_PREFIX}${sessionId}`,
      JSON.stringify(handoff),
    );
  } catch {
    // Ignore storage quota or private-mode failures; live page falls back to /token.
  }
}

export function consumeSessionHandoff(
  sessionId: string,
): SessionLaunchHandoff | null {
  if (typeof window === "undefined") return null;
  const key = `${STORAGE_PREFIX}${sessionId}`;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    window.sessionStorage.removeItem(key);
    const parsed = JSON.parse(raw) as Partial<SessionLaunchHandoff>;
    if (
      parsed.connection &&
      typeof parsed.connection.livekitUrl === "string" &&
      typeof parsed.connection.roomName === "string" &&
      typeof parsed.connection.token === "string"
    ) {
      return {
        connection: parsed.connection,
        micDeviceId:
          typeof parsed.micDeviceId === "string"
            ? parsed.micDeviceId
            : undefined,
        speakerDeviceId:
          typeof parsed.speakerDeviceId === "string"
            ? parsed.speakerDeviceId
            : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatDurationLabel(seconds: number | null): string {
  if (seconds === null || seconds < 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
}

export function formatSessionStatus(status: InterviewSessionStatus): string {
  switch (status) {
    case "created":
      return "Ready";
    case "in_progress":
      return "In progress";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
  }
}

export function formatFeedbackStatus(status: InterviewFeedbackStatus): string {
  switch (status) {
    case "pending":
      return "Report pending";
    case "processing":
      return "Analyzing responses…";
    case "ready":
      return "Report ready";
    case "failed":
      return "Report unavailable";
  }
}

export function formatHireSignal(signal: string | null): string | null {
  if (!signal) return null;
  switch (signal) {
    case "strong_yes":
      return "Strong yes";
    case "yes":
      return "Yes";
    case "lean_yes":
      return "Lean yes";
    case "lean_no":
      return "Lean no";
    case "no":
      return "No";
    default:
      return signal.replaceAll("_", " ");
  }
}

export function hireSignalBadgeClasses(signal: string | null): string {
  switch (signal) {
    case "strong_yes":
    case "yes":
      return "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300";
    case "lean_yes":
      return "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300";
    case "lean_no":
    case "no":
      return "bg-rose-500/12 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300";
    default:
      return "border border-rule bg-canvas text-ink-muted";
  }
}

export function topicScoreBarColorClass(score: number): string {
  if (score >= 7.5) return "bg-emerald-600 dark:bg-emerald-400";
  if (score >= 5) return "bg-amber-500 dark:bg-amber-400";
  return "bg-rose-600 dark:bg-rose-400";
}

export function formatEndedReason(reason: string | null): string | null {
  if (!reason) return null;
  const normalized = reason.toLowerCase();
  if (normalized === "completed") return null;
  if (normalized === "time_limit") return "Completed full time";
  if (normalized === "user_away") return "Ended after inactivity";
  if (normalized.startsWith("candidate_requested")) return "Ended early";
  if (normalized === "candidate_disconnected") return "Ended early";
  if (normalized === "session_interrupted") return "Disconnected unexpectedly";
  if (normalized === "dispatch_failed") return "Connection error";
  return reason.replaceAll("_", " ");
}

export function formatSessionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export const INTERVIEW_MODE_OPTIONS: ReadonlyArray<{
  value: InterviewMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "screening",
    label: "Recruiter screen",
    shortLabel: "Screening",
    description:
      "Balanced check on background, core stack depth, and role alignment.",
  },
  {
    value: "technical",
    label: "Technical deep-dive",
    shortLabel: "Technical",
    description:
      "Drills into implementation trade-offs, debugging, and bottlenecks from your resume.",
  },
  {
    value: "system_design",
    label: "System design",
    shortLabel: "System design",
    description:
      "Open-ended architecture, APIs, data modeling, and scaling tailored to the role.",
  },
  {
    value: "behavioral",
    label: "Behavioral (STAR)",
    shortLabel: "Behavioral",
    description:
      "Probes ownership, conflict resolution, incidents, and measurable leadership impact.",
  },
];

export const INTERVIEW_DIFFICULTY_OPTIONS: ReadonlyArray<{
  value: InterviewDifficulty;
  label: string;
  description: string;
}> = [
  {
    value: "supportive",
    label: "Warm",
    description: "Encouraging follow-ups with gentle nudges.",
  },
  {
    value: "standard",
    label: "Realistic",
    description: "Steady senior interviewer bar.",
  },
  {
    value: "bar_raiser",
    label: "Bar raiser",
    description: "Direct pushback on edge cases and metrics.",
  },
];

export const INTERVIEW_DURATION_OPTIONS: ReadonlyArray<{
  seconds: number;
  label: string;
  hint: string;
}> = [
  { seconds: 300, label: "5 min", hint: "Quick warm-up" },
  { seconds: 600, label: "10 min", hint: "Standard screen" },
  { seconds: 900, label: "15 min", hint: "Full deep-dive" },
];

export function formatInterviewMode(
  mode: InterviewMode | null | undefined,
): string {
  switch (mode) {
    case "technical":
      return "Technical deep-dive";
    case "system_design":
      return "System design";
    case "behavioral":
      return "Behavioral";
    case "screening":
    default:
      return "Recruiter screen";
  }
}

export function formatInterviewDifficulty(
  difficulty: InterviewDifficulty | null | undefined,
): string {
  switch (difficulty) {
    case "supportive":
      return "Warm";
    case "bar_raiser":
      return "Bar raiser";
    case "standard":
    default:
      return "Realistic";
  }
}
