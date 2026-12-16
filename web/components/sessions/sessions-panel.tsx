"use client";

import { useLayoutEffect, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Mic,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import {
  formatDurationLabel,
  formatEndedReason,
  formatHireSignal,
  formatInterviewMode,
  formatSessionDate,
  formatSessionStatus,
  hireSignalBadgeClasses,
} from "@/lib/session-handoff";
import type {
  InterviewSessionStatus,
  SessionListItem,
} from "@/lib/session-schema";
import { useLiveSessions } from "@/lib/use-dashboard-resources";

interface SessionsPanelProps {
  initialSessions: SessionListItem[];
}

function statusPillClasses(status: InterviewSessionStatus): string {
  switch (status) {
    case "in_progress":
      return "bg-signal/15 text-signal-ink dark:text-signal-bright";
    case "created":
      return "border border-rule bg-surface-subtle text-ink-muted";
    case "completed":
      return "border border-rule bg-surface text-ink-muted";
    case "failed":
      return "bg-danger-ink/12 text-danger-ink";
  }
}

export function SessionsPanel({ initialSessions }: SessionsPanelProps) {
  const router = useRouter();
  const { data: sessions, setData: setSessions } =
    useLiveSessions(initialSessions);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useLayoutEffect(() => {
    return () => {
      setConfirmDeleteId(null);
      setErrorMessage(null);
    };
  }, []);

  async function handleDelete(id: string) {
    setDeletingId(id);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/sessions/${id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setErrorMessage(payload.error ?? "Could not delete this session.");
        return;
      }
      setSessions((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
      router.refresh();
    } catch {
      setErrorMessage("Network error while deleting session. Try again.");
    } finally {
      setDeletingId(null);
    }
  }

  if (sessions.length === 0) {
    return (
      <div className="border-t border-rule py-10">
        <h2 className="text-sm font-semibold text-ink">
          No screening sessions yet
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
          Start a 10-minute mock screening to record your conversation
          transcript and recruiter notes here.
        </p>
        <div className="mt-5">
          <Link
            href="/app/new"
            className="button--brand inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold"
          >
            <Mic className="size-3.5" aria-hidden="true" />
            <span>Start interview</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-danger-ink/35 bg-surface px-4 py-2.5 text-xs text-danger-ink"
        >
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <ul className="divide-y divide-rule border-y border-rule">
        {sessions.map((item) => {
          const isActive =
            item.status === "created" || item.status === "in_progress";
          const isConfirming = confirmDeleteId === item.id;
          const isDeleting = deletingId === item.id;
          const endedLabel = formatEndedReason(item.endedReason);
          const isGraded =
            item.feedbackStatus === "ready" && item.overallScore !== null;
          const signalLabel = isGraded
            ? formatHireSignal(item.hireSignal)
            : null;
          const durationText =
            item.actualDurationSec !== null
              ? formatDurationLabel(item.actualDurationSec)
              : formatDurationLabel(item.targetDurationSec);

          return (
            <li
              key={item.id}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={
                      isActive
                        ? `/app/sessions/${item.id}/live`
                        : `/app/sessions/${item.id}`
                    }
                    className="truncate text-sm font-semibold tracking-[-0.01em] text-ink underline-offset-4 hover:underline"
                  >
                    {item.jobTitle}
                  </Link>
                  {item.jobCompany ? (
                    <span className="truncate text-xs text-ink-muted">
                      {item.jobCompany}
                    </span>
                  ) : null}
                  {!isGraded && item.feedbackStatus !== "processing" ? (
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
                        statusPillClasses(item.status),
                      )}
                    >
                      {formatSessionStatus(item.status)}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-ink-muted">
                  <span>{formatInterviewMode(item.agenda.mode)}</span>
                  <span className="truncate">{item.resumeFileName}</span>
                  <span>{durationText}</span>
                  {item.transcriptTurnCount > 0 ? (
                    <span>
                      {item.transcriptTurnCount}{" "}
                      {item.transcriptTurnCount === 1 ? "turn" : "turns"}
                    </span>
                  ) : null}
                  {endedLabel && item.status === "completed" ? (
                    <span>{endedLabel}</span>
                  ) : null}
                  <span>{formatSessionDate(item.createdAt)}</span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                {isGraded ? (
                  <div className="flex items-baseline gap-2 pr-1 text-right">
                    <span className="text-sm font-semibold tabular-nums text-ink">
                      {item.overallScore}
                      <span className="text-xs font-normal text-ink-muted">
                        /100
                      </span>
                    </span>
                    {signalLabel ? (
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
                          hireSignalBadgeClasses(item.hireSignal),
                        )}
                      >
                        {signalLabel}
                      </span>
                    ) : null}
                  </div>
                ) : item.feedbackStatus === "processing" ? (
                  <span className="pr-1 text-xs font-medium text-signal-ink dark:text-signal-bright">
                    Analyzing…
                  </span>
                ) : null}

                <div className="flex items-center gap-2">
                  {isActive ? (
                    <Link
                      href={`/app/sessions/${item.id}/live`}
                      className="button--brand inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Mic className="size-3.5" aria-hidden="true" />
                      <span>Rejoin room</span>
                    </Link>
                  ) : (
                    <Link
                      href={`/app/sessions/${item.id}`}
                      className="inline-flex h-8 items-center rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
                    >
                      {isGraded ? "View report" : "View transcript"}
                    </Link>
                  )}

                {isConfirming ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleDelete(item.id)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-danger-ink px-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                      {isDeleting ? (
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmDeleteId(null)}
                      className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-rule bg-surface px-2.5 text-xs font-medium text-ink-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`Delete ${item.jobTitle} session`}
                    onClick={() => {
                      setErrorMessage(null);
                      setConfirmDeleteId(item.id);
                    }}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-transparent text-ink-muted transition-colors hover:border-rule hover:bg-surface hover:text-danger-ink"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
