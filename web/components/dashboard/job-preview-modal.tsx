"use client";

import { useEffect } from "react";
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { JobListItem } from "@/lib/job-schema";

interface JobPreviewModalProps {
  job: JobListItem | null;
  onClose: () => void;
  onReparse: (jobId: string) => Promise<void>;
  isReparsing: boolean;
}

function getHostname(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function JobPreviewModal({
  job,
  onClose,
  onReparse,
  isReparsing,
}: JobPreviewModalProps) {
  useEffect(() => {
    if (!job) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [job, onClose]);

  if (!job) return null;

  const data = job.parsedData;
  const host = getHostname(job.sourceUrl);
  const subtitleParts = [
    job.company || data?.company,
    job.location || data?.location,
  ].filter(Boolean);
  const subtitle =
    subtitleParts.length > 0
      ? subtitleParts.join(", ")
      : host
        ? `Imported from ${host}`
        : "Pasted description";

  const detailItems: Array<{ label: string; value: string }> = [];
  if (data?.seniority) {
    detailItems.push({ label: "Seniority", value: data.seniority });
  }
  if (data?.employmentType) {
    detailItems.push({ label: "Type", value: data.employmentType });
  }
  if (data?.compensation) {
    detailItems.push({ label: "Compensation", value: data.compensation });
  }
  const locationAlreadyInSubtitle = Boolean(job.location || data?.location);
  if (data?.location && !locationAlreadyInSubtitle) {
    detailItems.push({ label: "Location", value: data.location });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-preview-title"
    >
      <button
        type="button"
        aria-label="Close job preview"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
      />

      <div className="relative z-10 flex max-h-[88svh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-rule bg-surface text-ink shadow-[0_24px_64px_-20px_rgba(20,20,19,0.45)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id="job-preview-title"
              className="truncate text-base font-semibold tracking-[-0.02em] text-ink"
            >
              {job.title}
            </h2>
            <p className="mt-0.5 truncate text-xs text-ink-muted">{subtitle}</p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {job.sourceUrl ? (
              <a
                href={job.sourceUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Open original job posting"
                className="inline-flex size-8 items-center justify-center gap-1.5 rounded-lg border border-rule bg-surface-subtle text-xs font-medium text-ink transition-colors hover:border-ink-muted sm:w-auto sm:px-3"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Original link</span>
              </a>
            ) : null}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-rule bg-surface-subtle text-ink-muted transition-colors hover:border-ink-muted hover:text-ink"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {job.parseStatus === "processing" ? (
            <div className="flex flex-col items-start gap-2.5 py-10">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                <Loader2
                  className="size-4 animate-spin text-signal"
                  aria-hidden="true"
                />
                <span>Reading job posting…</span>
              </div>
              <p className="max-w-md text-xs leading-relaxed text-ink-muted">
                We&apos;re organizing the requirements, skills, and screening
                topics for the interviewer. This window updates automatically
                once it&apos;s ready.
              </p>
            </div>
          ) : job.parseStatus === "failed" || !data ? (
            <div className="space-y-3 py-8">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-danger-ink">
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                <span>Couldn&apos;t read this posting</span>
              </div>
              {job.parseError ? (
                <p className="max-w-lg text-xs leading-relaxed text-ink-muted">
                  {job.parseError}
                </p>
              ) : null}
              <button
                type="button"
                disabled={isReparsing}
                onClick={() => void onReparse(job.id)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-rule bg-surface-subtle px-3 text-xs font-medium text-ink transition-colors hover:border-ink-muted disabled:opacity-60"
              >
                <RefreshCw
                  className={cn("size-3.5", isReparsing && "animate-spin")}
                  aria-hidden="true"
                />
                <span>Try again</span>
              </button>
            </div>
          ) : (
            <div className="space-y-6 text-sm">
              {/* Summary */}
              {data.summary ? (
                <p className="max-w-2xl text-xs leading-relaxed text-ink-muted">
                  {data.summary}
                </p>
              ) : null}

              {/* Screening focus areas — the single emphasized studio block */}
              {data.screeningTopics.length > 0 ? (
                <section className="space-y-2.5 rounded-xl border border-rule border-l-2 border-l-signal bg-surface-subtle/60 p-4">
                  <h4 className="text-xs font-semibold text-ink">
                    Likely screening topics
                  </h4>
                  <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-ink">
                    {data.screeningTopics.map((topic, idx) => (
                      <li key={idx}>{topic}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {/* Responsibilities */}
              {data.responsibilities.length > 0 ? (
                <section className="space-y-2 border-t border-rule pt-5">
                  <h4 className="text-xs font-semibold text-ink">
                    Key responsibilities
                  </h4>
                  <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted">
                    {data.responsibilities.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {/* Must-have skills */}
              {data.mustHaveSkills.length > 0 ? (
                <section className="space-y-2 border-t border-rule pt-5">
                  <h4 className="text-xs font-semibold text-ink">
                    Must-have skills
                  </h4>
                  {data.mustHaveSkills.some((s) => s.length > 45) ? (
                    <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted">
                      {data.mustHaveSkills.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="max-w-2xl text-xs leading-relaxed text-ink-muted">
                      {data.mustHaveSkills.join(", ")}
                    </p>
                  )}
                </section>
              ) : null}

              {/* Nice-to-have skills */}
              {data.niceToHaveSkills.length > 0 ? (
                <section className="space-y-2 border-t border-rule pt-5">
                  <h4 className="text-xs font-semibold text-ink">
                    Nice to have
                  </h4>
                  {data.niceToHaveSkills.some((s) => s.length > 45) ? (
                    <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted">
                      {data.niceToHaveSkills.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="max-w-2xl text-xs leading-relaxed text-ink-muted">
                      {data.niceToHaveSkills.join(", ")}
                    </p>
                  )}
                </section>
              ) : null}

              {/* Role details */}
              {detailItems.length > 0 ? (
                <section className="space-y-2 border-t border-rule pt-5">
                  <h4 className="text-xs font-semibold text-ink">
                    Role details
                  </h4>
                  <dl className="space-y-1.5 text-xs">
                    {detailItems.map((detail) => (
                      <div key={detail.label} className="flex gap-2">
                        <dt className="shrink-0 font-medium text-ink">
                          {detail.label}:
                        </dt>
                        <dd className="text-ink-muted">{detail.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
