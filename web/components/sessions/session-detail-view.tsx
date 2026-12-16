"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  SessionAudioPlayer,
  type AudioSeekRequest,
} from "@/components/sessions/session-audio-player";
import { SessionReportView } from "@/components/sessions/session-report-view";
import { cn } from "@/lib/cn";
import {
  formatClock,
  formatDurationLabel,
  formatEndedReason,
  formatFeedbackStatus,
  formatInterviewDifficulty,
  formatInterviewMode,
  formatSessionDate,
  formatSessionStatus,
} from "@/lib/session-handoff";
import type { SessionDetailItem } from "@/lib/session-schema";
import { revalidateSessions } from "@/lib/use-dashboard-resources";

interface SessionDetailViewProps {
  initialSession: SessionDetailItem;
}

function normalizeTranscriptText(text: string): string {
  return text.replace(/([.!?])([A-Z][a-z])/g, "$1 $2").trim();
}

export function SessionDetailView({ initialSession }: SessionDetailViewProps) {
  const router = useRouter();
  const [polledSession, setPolledSession] = useState<SessionDetailItem | null>(
    null,
  );
  const session =
    polledSession && polledSession.id === initialSession.id
      ? polledSession
      : initialSession;
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [highlightedTurnId, setHighlightedTurnId] = useState<string | null>(
    null,
  );
  const highlightTimeoutRef = useRef<number | null>(null);
  const [seekRequest, setSeekRequest] = useState<AudioSeekRequest | null>(null);
  const seekNonceRef = useRef(0);
  const [playingTurnId, setPlayingTurnId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRegrading, setIsRegrading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useLayoutEffect(() => {
    return () => {
      setConfirmDelete(false);
      setErrorMessage(null);
      setHighlightedTurnId(null);
      setPlayingTurnId(null);
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
        highlightTimeoutRef.current = null;
      }
    };
  }, []);

  // Poll while a session is still wrapping up or Gemini grading is in progress.
  const shouldPoll =
    session.status === "created" ||
    session.status === "in_progress" ||
    session.feedbackStatus === "processing";

  useEffect(() => {
    if (!shouldPoll) return;
    let cancelled = false;
    let attempts = 0;

    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        window.clearInterval(timer);
        return;
      }
      void (async () => {
        try {
          const response = await fetch(`/api/sessions/${session.id}`, {
            cache: "no-store",
          });
          if (!response.ok || cancelled) return;
          const payload = (await response.json()) as {
            session?: SessionDetailItem;
          };
          if (payload.session && !cancelled) {
            setPolledSession(payload.session);
            if (
              (payload.session.status === "completed" ||
                payload.session.status === "failed") &&
              payload.session.feedbackStatus !== "processing"
            ) {
              void revalidateSessions();
            }
          }
        } catch {
          // Ignore transient network errors during poll.
        }
      })();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session.id, shouldPoll]);

  const topicTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const topic of session.agenda.topics) {
      map.set(topic.id, topic.title);
    }
    return map;
  }, [session.agenda.topics]);

  const topicCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const turn of session.transcript) {
      if (turn.topicId) {
        counts.set(turn.topicId, (counts.get(turn.topicId) ?? 0) + 1);
      }
    }
    return counts;
  }, [session.transcript]);

  const visibleTurns = useMemo(() => {
    if (!selectedTopicId) return session.transcript;
    return session.transcript.filter((t) => t.topicId === selectedTopicId);
  }, [selectedTopicId, session.transcript]);

  const coachingTimestamps = useMemo(
    () =>
      (session.report?.coachingMoments ?? []).map((m) => m.timestampSec),
    [session.report],
  );

  const handlePlaybackChange = useCallback(
    (currentTimeSec: number, playing: boolean) => {
      if (!playing) {
        setPlayingTurnId(null);
        return;
      }
      const active = session.transcript.find(
        (turn) =>
          currentTimeSec >= Math.max(0, turn.startOffsetSec - 0.3) &&
          currentTimeSec <= turn.endOffsetSec + 0.6,
      );
      setPlayingTurnId(active?.id ?? null);
    },
    [session.transcript],
  );

  function handlePlayAt(seconds: number) {
    seekNonceRef.current += 1;
    setSeekRequest({
      seconds: Math.max(0, seconds),
      autoPlay: true,
      nonce: seekNonceRef.current,
    });
  }

  function handlePlayMoment(timestampSec: number, turnId: string | null) {
    // 1-second lead-in so the user catches the start of their sentence cleanly.
    handlePlayAt(Math.max(0, timestampSec - 1));
    if (turnId) {
      setHighlightedTurnId(turnId);
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
      highlightTimeoutRef.current = window.setTimeout(() => {
        setHighlightedTurnId(null);
        highlightTimeoutRef.current = null;
      }, 2600);
    }
  }

  async function handleRegrade() {
    if (isRegrading) return;
    setIsRegrading(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/sessions/${session.id}/regrade`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        session?: SessionDetailItem;
        error?: string;
      };
      if (!response.ok) {
        setErrorMessage(
          payload.error ?? "Could not start feedback generation.",
        );
        return;
      }
      if (payload.session) {
        setPolledSession(payload.session);
      }
      void revalidateSessions();
      router.refresh();
    } catch {
      setErrorMessage("Network error while starting feedback generation.");
    } finally {
      setIsRegrading(false);
    }
  }

  function handleJumpToTurn(turnId: string) {
    setSelectedTopicId(null);
    setHighlightedTurnId(turnId);

    if (highlightTimeoutRef.current !== null) {
      window.clearTimeout(highlightTimeoutRef.current);
    }

    window.requestAnimationFrame(() => {
      const el = document.getElementById(`turn-${turnId}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    highlightTimeoutRef.current = window.setTimeout(() => {
      setHighlightedTurnId(null);
      highlightTimeoutRef.current = null;
    }, 2600);
  }

  async function handleDelete() {
    setIsDeleting(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/sessions/${session.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setErrorMessage(payload.error ?? "Could not delete this session.");
        return;
      }
      void revalidateSessions();
      router.refresh();
      router.replace("/app/sessions");
    } catch {
      setErrorMessage("Network error while deleting session.");
    } finally {
      setIsDeleting(false);
    }
  }

  const isActive =
    session.status === "created" || session.status === "in_progress";
  const endedLabel = formatEndedReason(session.endedReason);
  const hasUserTurns = useMemo(
    () =>
      session.transcript.some(
        (turn) => turn.role === "user" && turn.text.trim().length > 0,
      ),
    [session.transcript],
  );
  const hasGradedReport =
    session.feedbackStatus === "ready" &&
    session.report !== null &&
    (session.report.overallScore !== null || Boolean(session.report.summary));
  const hasRecording = Boolean(session.recordingStorageKey);

  return (
    <div className="space-y-8">
      {/* Top breadcrumb + delete */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/app/sessions"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Sessions</span>
        </Link>

        <div className="flex items-center gap-2">
          {confirmDelete ? (
            <>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleDelete()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-danger-ink px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {isDeleting ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                <span>Confirm delete</span>
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setConfirmDelete(false)}
                className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink-muted transition-colors hover:border-danger-ink/40 hover:text-danger-ink"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-danger-ink/35 bg-surface px-4 py-2.5 text-xs text-danger-ink"
        >
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Rejoin banner when session is still live */}
      {isActive ? (
        <div className="flex flex-col gap-3 rounded-xl border border-signal/35 bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-ink">
              This screening session is still active
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              Rejoin the live voice room to continue your conversation with
              Alex.
            </p>
          </div>
          <Link
            href={`/app/sessions/${session.id}/live`}
            className="button--brand inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-4 text-xs font-semibold"
          >
            <Mic className="size-3.5" aria-hidden="true" />
            <span>Rejoin screening room</span>
          </Link>
        </div>
      ) : null}

      {/* Session header */}
      <header className="space-y-4 border-b border-rule pb-6">
        <div className="space-y-1">
          <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-ink">
            {session.jobTitle}
          </h1>
          {session.jobCompany ? (
            <p className="text-sm text-ink-muted">{session.jobCompany}</p>
          ) : null}
        </div>

        <dl className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-ink-muted">Round</dt>
            <dd className="mt-0.5 flex flex-wrap items-baseline gap-1.5 font-semibold text-ink">
              <span>{formatInterviewMode(session.agenda.mode)}</span>
              {session.agenda.difficulty &&
              session.agenda.difficulty !== "standard" ? (
                <span className="font-normal text-ink-muted">
                  ({formatInterviewDifficulty(session.agenda.difficulty)})
                </span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">
              {session.status === "completed" ? "Duration" : "Status"}
            </dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-ink">
              {session.status === "completed"
                ? session.actualDurationSec !== null
                  ? formatDurationLabel(session.actualDurationSec)
                  : formatDurationLabel(session.targetDurationSec)
                : endedLabel || formatSessionStatus(session.status)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Resume</dt>
            <dd className="mt-0.5 truncate font-semibold text-ink">
              {session.resumeFileName}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Recorded</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-ink">
              {formatSessionDate(session.createdAt)}
            </dd>
          </div>
        </dl>
      </header>

      {/* Dual-lane voice conversation audio player */}
      {hasRecording ? (
        <SessionAudioPlayer
          key={session.id}
          sessionId={session.id}
          fallbackDurationSec={session.actualDurationSec}
          turns={session.transcript}
          topicTitleMap={topicTitleMap}
          coachingTimestamps={coachingTimestamps}
          seekRequest={seekRequest}
          onPlaybackChange={handlePlaybackChange}
        />
      ) : null}

      {/* Feedback notes section */}
      <section aria-labelledby="feedback-heading" className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="feedback-heading"
            className="text-sm font-semibold tracking-[-0.01em] text-ink"
          >
            Recruiter feedback
          </h2>
          {hasGradedReport ? (
            <button
              type="button"
              disabled={isRegrading}
              onClick={() => void handleRegrade()}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink-muted transition-colors hover:border-ink-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRegrading ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-3.5" aria-hidden="true" />
              )}
              <span>{isRegrading ? "Analyzing…" : "Regenerate"}</span>
            </button>
          ) : (
            <span className="text-xs text-ink-muted">
              {formatFeedbackStatus(session.feedbackStatus)}
            </span>
          )}
        </div>

        {hasGradedReport && session.report ? (
          <SessionReportView
            report={session.report}
            transcript={session.transcript}
            topicTitleMap={topicTitleMap}
            hasRecording={hasRecording}
            onJumpToTurn={handleJumpToTurn}
            onPlayMoment={handlePlayMoment}
          />
        ) : session.feedbackStatus === "processing" ? (
          <div className="flex items-center gap-2.5 py-2 text-xs text-ink-muted">
            <Loader2
              className="size-4 shrink-0 animate-spin text-signal-ink dark:text-signal-bright"
              aria-hidden="true"
            />
            <span>
              Analyzing your answers against the job requirements and resume…
            </span>
          </div>
        ) : session.status === "completed" && hasUserTurns ? (
          <div className="flex flex-col gap-3 py-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-xl text-xs leading-relaxed text-ink-muted">
              {session.feedbackStatus === "failed"
                ? "Feedback generation failed for this session. Try running it again."
                : "Your transcript is ready for scoring and coaching notes."}
            </p>
            <button
              type="button"
              disabled={isRegrading}
              onClick={() => void handleRegrade()}
              className="button--brand inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-lg px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRegrading ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-3.5" aria-hidden="true" />
              )}
              <span>
                {session.feedbackStatus === "failed"
                  ? "Retry feedback"
                  : "Generate feedback"}
              </span>
            </button>
          </div>
        ) : (
          <p className="max-w-xl py-1 text-xs leading-relaxed text-ink-muted">
            {session.status === "completed"
              ? "No candidate responses were recorded during this call, so a feedback report cannot be generated."
              : "Finish the screening call to record the transcript and generate recruiter notes."}
          </p>
        )}
      </section>

      {/* Transcript + hairline topic filter strip */}
      <section aria-labelledby="transcript-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="transcript-heading"
            className="text-sm font-semibold tracking-[-0.01em] text-ink"
          >
            Transcript
          </h2>
          <span className="text-xs tabular-nums text-ink-muted">
            {visibleTurns.length}{" "}
            {visibleTurns.length === 1 ? "turn" : "turns"}
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Filter transcript by agenda topic"
          className="flex flex-wrap items-center gap-1.5 border-b border-rule pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedTopicId === null}
            onClick={() => setSelectedTopicId(null)}
            className={cn(
              "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              selectedTopicId === null
                ? "bg-surface font-semibold text-ink ring-1 ring-rule"
                : "text-ink-muted hover:text-ink",
            )}
          >
            All topics
          </button>
          {session.agenda.topics.map((topic) => {
            const isSelected = selectedTopicId === topic.id;
            const count = topicCounts.get(topic.id) ?? 0;
            return (
              <button
                key={topic.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedTopicId(topic.id)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors",
                  isSelected
                    ? "bg-surface font-semibold text-ink ring-1 ring-rule"
                    : count === 0
                      ? "text-ink-muted/55 hover:text-ink-muted"
                      : "font-medium text-ink-muted hover:text-ink",
                )}
              >
                <span>{topic.title}</span>
                {count > 0 ? (
                  <span className="tabular-nums text-[11px] text-ink-muted">
                    ({count})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {visibleTurns.length === 0 ? (
          <div className="py-8">
            <p className="text-sm font-medium text-ink">
              {selectedTopicId
                ? "No turns recorded under this topic"
                : isActive
                  ? "Waiting for transcript…"
                  : "No transcript recorded"}
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
              {selectedTopicId
                ? "Switch back to All topics to read the full conversation."
                : isActive
                  ? "Turns appear here automatically once the call ends."
                  : "Start a new screening session and speak with Alex to capture a transcript."}
            </p>
          </div>
        ) : (
          <ol className="divide-y divide-rule border-b border-rule">
            {visibleTurns.map((turn) => {
              const isAssistant = turn.role === "assistant";
              const isHighlighted = highlightedTurnId === turn.id;
              const isCurrentlyPlaying = playingTurnId === turn.id;
              const topicLabel = turn.topicId
                ? topicTitleMap.get(turn.topicId)
                : null;
              return (
                <li
                  key={turn.id}
                  id={`turn-${turn.id}`}
                  className={cn(
                    "-mx-3 rounded-lg px-3 py-4 transition-colors duration-300",
                    isHighlighted || isCurrentlyPlaying ? "bg-signal/10" : "",
                  )}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "text-xs font-semibold",
                          isAssistant
                            ? "text-signal-ink dark:text-signal-bright"
                            : "text-ink",
                        )}
                      >
                        {isAssistant ? "Alex" : "You"}
                      </span>
                      {topicLabel ? (
                        <span className="text-[11px] text-ink-muted">
                          {topicLabel}
                        </span>
                      ) : null}
                      {turn.interrupted ? (
                        <span className="rounded-full bg-rule/60 px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                          Interrupted
                        </span>
                      ) : null}
                    </div>

                    {hasRecording ? (
                      <button
                        type="button"
                        onClick={() => handlePlayAt(turn.startOffsetSec)}
                        aria-label={`Play from ${formatClock(turn.startOffsetSec)}`}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs tabular-nums transition-colors",
                          isCurrentlyPlaying
                            ? "bg-signal/15 font-semibold text-signal-ink dark:text-signal-bright"
                            : "text-ink-muted hover:bg-surface hover:text-ink",
                        )}
                      >
                        <Play
                          className="size-2.5 fill-current"
                          aria-hidden="true"
                        />
                        <span>{formatClock(turn.startOffsetSec)}</span>
                      </button>
                    ) : (
                      <span className="text-xs tabular-nums text-ink-muted">
                        {formatClock(turn.startOffsetSec)}
                      </span>
                    )}
                  </div>

                  <p className="mt-1.5 max-w-[74ch] text-sm leading-relaxed text-ink/90">
                    {normalizeTranscriptText(turn.text)}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
