import type {
  InterviewFeedbackStatus,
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
