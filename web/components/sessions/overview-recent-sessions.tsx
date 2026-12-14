"use client";

import { Mic } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import {
  formatDurationLabel,
  formatSessionDate,
  formatSessionStatus,
} from "@/lib/session-handoff";
import type { SessionListItem } from "@/lib/session-schema";
import { useLiveSessions } from "@/lib/use-dashboard-resources";

interface OverviewRecentSessionsProps {
  initialSessions: SessionListItem[];
}

export function OverviewRecentSessions({
  initialSessions,
}: OverviewRecentSessionsProps) {
  const { data: sessions } = useLiveSessions(initialSessions);
  const recent = sessions.slice(0, 5);

  if (recent.length === 0) {
    return (
      <div className="py-8">
        <p className="text-sm font-medium text-ink">No recordings yet</p>
        <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
          After your first 10-minute screening, your transcript and breakdown
          notes will be listed here.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-rule">
      {recent.map((item) => {
        const isActive =
          item.status === "created" || item.status === "in_progress";
        const href = isActive
          ? `/app/sessions/${item.id}/live`
          : `/app/sessions/${item.id}`;
        const durationText =
          item.actualDurationSec !== null
            ? formatDurationLabel(item.actualDurationSec)
            : formatDurationLabel(item.targetDurationSec);

        return (
          <li key={item.id}>
            <Link
              href={href}
              className="group flex flex-col gap-1.5 py-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-ink group-hover:underline">
                    {item.jobTitle}
                  </span>
                  {item.jobCompany ? (
                    <span className="truncate text-xs text-ink-muted">
                      {item.jobCompany}
                    </span>
                  ) : null}
                  {isActive ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-signal/15 px-2 py-0.5 text-[11px] font-medium text-signal-ink dark:text-signal-bright">
                      <Mic className="size-3" aria-hidden="true" />
                      <span>{formatSessionStatus(item.status)}</span>
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-ink-muted">
                  {item.resumeFileName}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-4 text-xs tabular-nums text-ink-muted">
                {item.feedbackStatus === "ready" &&
                item.overallScore !== null ? (
                  <span className="font-semibold text-ink">
                    {item.overallScore}
                    <span className="font-normal text-ink-muted">/100</span>
                  </span>
                ) : item.feedbackStatus === "processing" ? (
                  <span className="font-medium text-signal-ink dark:text-signal-bright">
                    Analyzing…
                  </span>
                ) : null}
                <span>{durationText}</span>
                <span
                  className={cn(isActive ? "font-medium text-ink" : "")}
                >
                  {isActive ? "Rejoin" : formatSessionDate(item.createdAt)}
                </span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
