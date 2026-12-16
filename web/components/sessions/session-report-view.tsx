"use client";

import { useMemo } from "react";
import { Play } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  formatClock,
  formatHireSignal,
  hireSignalBadgeClasses,
  topicScoreBarColorClass,
} from "@/lib/session-handoff";
import type {
  InterviewReportItem,
  TranscriptTurn,
} from "@/lib/session-schema";

interface SessionReportViewProps {
  report: InterviewReportItem;
  transcript: TranscriptTurn[];
  topicTitleMap: Map<string, string>;
  hasRecording?: boolean;
  onJumpToTurn: (turnId: string) => void;
  onPlayMoment?: (timestampSec: number, turnId: string | null) => void;
}

export function SessionReportView({
  report,
  transcript,
  topicTitleMap,
  hasRecording = false,
  onJumpToTurn,
  onPlayMoment,
}: SessionReportViewProps) {
  const signalLabel = formatHireSignal(report.hireSignal);

  const turnTopicMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const turn of transcript) {
      if (turn.topicId) {
        const title = topicTitleMap.get(turn.topicId);
        if (title) map.set(turn.id, title);
      }
    }
    return map;
  }, [transcript, topicTitleMap]);

  const sortedMoments = useMemo(
    () =>
      [...report.coachingMoments].sort(
        (a, b) => a.timestampSec - b.timestampSec,
      ),
    [report.coachingMoments],
  );

  return (
    <div className="space-y-10">
      {/* Focal centerpiece: unified recruiter debrief sheet */}
      <div className="rounded-xl border border-rule bg-surface p-6 sm:p-7">
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
          {report.overallScore !== null || signalLabel ? (
            <div className="flex shrink-0 flex-row items-baseline gap-3 md:w-32 md:flex-col md:gap-2">
              {report.overallScore !== null ? (
                <div className="flex items-baseline gap-1">
                  <span className="text-[40px] leading-none font-semibold tracking-[-0.04em] tabular-nums text-ink">
                    {report.overallScore}
                  </span>
                  <span className="text-sm font-medium tabular-nums text-ink-muted">
                    / 100
                  </span>
                </div>
              ) : null}

              {signalLabel ? (
                <span
                  className={cn(
                    "inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
                    hireSignalBadgeClasses(report.hireSignal),
                  )}
                >
                  {signalLabel}
                </span>
              ) : null}
            </div>
          ) : null}

          {report.summary ? (
            <p className="max-w-[66ch] text-[15px] leading-[1.6] text-ink">
              {report.summary}
            </p>
          ) : null}
        </div>

        {report.strengths.length > 0 || report.gaps.length > 0 ? (
          <div className="mt-6 grid gap-6 border-t border-rule pt-6 sm:grid-cols-2 sm:gap-8">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-ink">
                What worked well
              </h3>
              {report.strengths.length > 0 ? (
                <ul className="space-y-2.5 text-sm leading-relaxed text-ink/90">
                  {report.strengths.map((item, idx) => (
                    <li key={idx} className="flex gap-2.5">
                      <span
                        aria-hidden="true"
                        className="select-none font-semibold text-signal-ink dark:text-signal-bright"
                      >
                        +
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-muted">None highlighted.</p>
              )}
            </div>

            <div className="space-y-3 border-t border-rule pt-6 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
              <h3 className="text-xs font-semibold text-ink">
                Where to sharpen
              </h3>
              {report.gaps.length > 0 ? (
                <ul className="space-y-2.5 text-sm leading-relaxed text-ink/90">
                  {report.gaps.map((item, idx) => (
                    <li key={idx} className="flex gap-2.5">
                      <span
                        aria-hidden="true"
                        className="select-none font-medium text-ink-muted"
                      >
                        –
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-muted">
                  No major gaps flagged.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Per-topic rubric breakdown with compact right-aligned score meters */}
      {report.topicScores.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold tracking-[-0.01em] text-ink">
            Topic breakdown
          </h3>
          <ul className="divide-y divide-rule border-y border-rule">
            {report.topicScores.map((topic) => {
              const pct = Math.min(100, Math.max(0, (topic.score / 10) * 100));
              const isUntouched = topic.score === 0;
              return (
                <li
                  key={topic.topicId}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8"
                >
                  <div className="min-w-0 space-y-1">
                    <p
                      className={cn(
                        "text-sm font-semibold",
                        isUntouched ? "text-ink-muted" : "text-ink",
                      )}
                    >
                      {topic.title}
                    </p>
                    {topic.notes ? (
                      <p className="max-w-[66ch] text-sm leading-relaxed text-ink-muted">
                        {topic.notes}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-3 pt-0.5">
                    <div
                      aria-hidden="true"
                      className="h-1.5 w-20 overflow-hidden rounded-full bg-rule"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full",
                          topicScoreBarColorClass(topic.score),
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span
                      className={cn(
                        "w-12 text-right text-sm font-semibold tabular-nums",
                        isUntouched ? "text-ink-muted" : "text-ink",
                      )}
                    >
                      {topic.score.toFixed(1)}
                      <span className="text-xs font-normal text-ink-muted">
                        /10
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {/* Chronological coaching moments: before/after rewrite comparison */}
      {sortedMoments.length > 0 ? (
        <div className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-[-0.01em] text-ink">
              Coaching moments
            </h3>
            <span className="text-xs tabular-nums text-ink-muted">
              {sortedMoments.length}{" "}
              {sortedMoments.length === 1 ? "moment" : "moments"}
            </span>
          </div>

          <ol className="divide-y divide-rule border-y border-rule">
            {sortedMoments.map((moment, idx) => {
              const topicLabel = moment.turnId
                ? turnTopicMap.get(moment.turnId)
                : null;
              return (
                <li
                  key={`${moment.turnId ?? "m"}-${idx}`}
                  className="space-y-4 py-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {hasRecording && onPlayMoment ? (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayMoment(moment.timestampSec, moment.turnId)
                          }
                          aria-label={`Play moment at ${formatClock(moment.timestampSec)}`}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-signal/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-signal-ink transition-colors hover:bg-signal/18 dark:text-signal-bright"
                        >
                          <Play
                            className="size-2.5 fill-current"
                            aria-hidden="true"
                          />
                          <span>{formatClock(moment.timestampSec)}</span>
                        </button>
                      ) : (
                        <span className="text-xs font-semibold tabular-nums text-ink">
                          {formatClock(moment.timestampSec)}
                        </span>
                      )}
                      {topicLabel ? (
                        <span className="text-xs text-ink-muted">
                          {topicLabel}
                        </span>
                      ) : null}
                    </div>

                    {moment.turnId ? (
                      <button
                        type="button"
                        onClick={() => onJumpToTurn(moment.turnId!)}
                        className="cursor-pointer text-xs font-medium text-ink-muted underline-offset-4 transition-colors hover:text-ink hover:underline"
                      >
                        Jump to turn
                      </button>
                    ) : null}
                  </div>

                  <div className="grid gap-5 lg:grid-cols-2 lg:gap-8">
                    <div className="space-y-3">
                      <blockquote className="border-l-2 border-rule pl-3.5 text-sm leading-relaxed text-ink-muted">
                        “{moment.whatYouSaid.replace(/^[“"]|[”"]$/g, "")}”
                      </blockquote>
                      <p className="max-w-[60ch] text-sm leading-relaxed text-ink/90">
                        {moment.whyItFellShort}
                      </p>
                    </div>

                    <div className="border-l-2 border-signal pl-4">
                      <p className="text-xs font-semibold text-signal-ink dark:text-signal-bright">
                        Stronger phrasing
                      </p>
                      <p className="mt-1.5 text-sm leading-relaxed text-ink">
                        {moment.howToAnswerBetter}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </div>
  );
}
