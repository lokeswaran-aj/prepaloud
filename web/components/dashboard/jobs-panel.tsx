"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Eye,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { JobPreviewModal } from "@/components/dashboard/job-preview-modal";
import {
  getUnsupportedJobPortal,
  getUnsupportedPortalMessage,
  MIN_JOB_TEXT_CHARS,
  type JobListItem,
} from "@/lib/job-schema";

interface JobsPanelProps {
  initialJobs: JobListItem[];
}

function getHostname(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function formatSavedDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function summarizeJob(job: JobListItem): string {
  const parts = [job.company, job.location].filter(Boolean);
  if (parts.length > 0) {
    return parts.join(", ");
  }

  const host = getHostname(job.sourceUrl);
  if (host) {
    return `${host}, saved ${formatSavedDate(job.createdAt)}`;
  }

  return `Saved ${formatSavedDate(job.createdAt)}`;
}

export function JobsPanel({ initialJobs }: JobsPanelProps) {
  const [jobs, setJobs] = useState<JobListItem[]>(initialJobs);
  const [manualMode, setManualMode] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const hasProcessing = jobs.some((j) => j.parseStatus === "processing");
  const activePreview =
    previewId ? (jobs.find((j) => j.id === previewId) ?? null) : null;
  const unsupportedPortal = !manualMode ? getUnsupportedJobPortal(url) : null;
  const inlineError = unsupportedPortal
    ? getUnsupportedPortalMessage(unsupportedPortal)
    : error;

  const fetchJobs = useCallback(async () => {
    try {
      const response = await fetch("/api/jobs", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { jobs: JobListItem[] };
      setJobs(data.jobs);
    } catch {
      // Transient poll failure; next 3s tick retries
    }
  }, []);

  useEffect(() => {
    if (!hasProcessing) return;
    const interval = window.setInterval(() => {
      void fetchJobs();
    }, 3_000);
    return () => window.clearInterval(interval);
  }, [hasProcessing, fetchJobs]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!manualMode) {
      if (!url.trim()) {
        setError("Enter a job posting URL to import.");
        return;
      }
      if (unsupportedPortal) {
        setError(getUnsupportedPortalMessage(unsupportedPortal));
        return;
      }
    } else if (description.trim().length < MIN_JOB_TEXT_CHARS) {
      setError("Paste at least a few sentences of the job description.");
      return;
    }

    setIsSubmitting(true);
    try {
      const payloadBody = !manualMode
        ? { sourceType: "url" as const, url: url.trim() }
        : {
            sourceType: "manual" as const,
            title: title.trim() || undefined,
            rawText: description.trim(),
          };

      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        job?: JobListItem;
        error?: string;
      };

      if (!response.ok || !payload.job) {
        setError(payload.error ?? "Could not save this job posting. Try again.");
        return;
      }

      const created = payload.job;
      setJobs((prev) => [created, ...prev]);

      if (!manualMode) {
        setUrl("");
      } else {
        setTitle("");
        setDescription("");
      }
    } catch {
      setError("Network error while saving. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleReparse(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/jobs/${id}/reparse`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        job?: JobListItem;
        error?: string;
      };

      if (!response.ok || !payload.job) {
        setError(payload.error ?? "Could not restart reading this posting.");
        return;
      }

      const updated = payload.job;
      setJobs((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/jobs/${id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "Could not delete this job posting.");
        return;
      }

      if (previewId === id) {
        setPreviewId(null);
      }
      setJobs((prev) => prev.filter((item) => item.id !== id));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="rounded-xl border border-rule bg-surface p-5">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!manualMode ? (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="jobs-url-input"
                  className="block text-sm font-semibold text-ink"
                >
                  Import from a job link
                </label>
                <p className="text-xs text-ink-muted">
                  Supports Greenhouse, Lever, Ashby, Workday, Wellfound, and
                  most company career pages.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    id="jobs-url-input"
                    type="url"
                    aria-invalid={Boolean(inlineError)}
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setError(null);
                    }}
                    placeholder="https://jobs.lever.co/company/role-id"
                    className={`h-10 w-full rounded-lg border bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none sm:flex-1 ${
                      inlineError
                        ? "border-danger-ink/70 focus:border-danger-ink"
                        : "border-rule focus:border-ink"
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={isSubmitting || Boolean(unsupportedPortal)}
                    className="button--brand inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Importing…</span>
                      </>
                    ) : (
                      <span>Import link</span>
                    )}
                  </button>
                </div>

                {inlineError ? (
                  <p role="alert" className="text-xs font-medium text-danger-ink">
                    {inlineError}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3 text-xs text-ink-muted">
                <span>Posting behind a login wall?</span>
                <button
                  type="button"
                  onClick={() => {
                    setManualMode(true);
                    setError(null);
                  }}
                  className="cursor-pointer font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
                >
                  Paste job description instead
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Paste job description
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Add the role title and description text directly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setManualMode(false);
                    setError(null);
                  }}
                  className="cursor-pointer text-xs font-medium text-ink-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                >
                  Import from link instead
                </button>
              </div>

              <div className="space-y-2.5">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Company and role title (optional)"
                  aria-label="Role title"
                  className="h-10 w-full rounded-lg border border-rule bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink"
                />
                <textarea
                  rows={5}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setError(null);
                  }}
                  placeholder="Paste the full job description here"
                  aria-label="Job description"
                  className="w-full rounded-lg border border-rule bg-surface-subtle px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink"
                />
                {manualMode && inlineError ? (
                  <p role="alert" className="text-xs font-medium text-danger-ink">
                    {inlineError}
                  </p>
                ) : null}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="button--brand inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:opacity-60 sm:w-auto"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Saving…</span>
                      </>
                    ) : (
                      <span>Save job</span>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </div>

      <section aria-labelledby="saved-jobs-heading">
        <div className="flex items-baseline justify-between border-b border-rule pb-3">
          <h2
            id="saved-jobs-heading"
            className="text-sm font-semibold text-ink"
          >
            Saved postings
          </h2>
          {jobs.length > 0 ? (
            <span className="text-xs text-ink-muted">
              {jobs.length} {jobs.length === 1 ? "job" : "jobs"}
            </span>
          ) : null}
        </div>

        {jobs.length === 0 ? (
          <div className="py-8">
            <p className="text-sm font-medium text-ink">No saved jobs yet</p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
              Import a link above or paste a job description to reuse it across
              screening calls.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-rule">
            {jobs.map((item) => {
              const isBusy = busyId === item.id;

              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewId(item.id)}
                    className="group min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-ink group-hover:underline group-hover:decoration-rule group-hover:underline-offset-4">
                        {item.title}
                      </span>

                      {item.parseStatus === "processing" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-signal-ink dark:text-signal-bright">
                          <Loader2
                            className="size-3 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Reading posting…</span>
                        </span>
                      ) : item.parseStatus === "failed" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-danger-ink">
                          <AlertCircle className="size-3" aria-hidden="true" />
                          <span>Couldn&apos;t read posting</span>
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-1 truncate text-xs text-ink-muted">
                      {summarizeJob(item)}
                    </p>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.parseStatus === "failed" ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReparse(item.id)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-rule bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink-muted disabled:opacity-60"
                      >
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        <span>Try again</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setPreviewId(item.id)}
                      aria-label={`View ${item.title}`}
                      title="View job posting"
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-rule bg-surface text-ink-muted transition-colors hover:border-ink-muted hover:text-ink"
                    >
                      <Eye className="size-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(item.id)}
                      aria-label={`Delete ${item.title}`}
                      title="Delete job posting"
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-rule bg-surface text-ink-muted transition-colors hover:border-danger-ink/50 hover:text-danger-ink disabled:opacity-60"
                    >
                      {isBusy ? (
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <JobPreviewModal
        key={activePreview?.id ?? "closed"}
        job={activePreview}
        onClose={() => setPreviewId(null)}
        onReparse={handleReparse}
        isReparsing={activePreview ? busyId === activePreview.id : false}
      />
    </div>
  );
}
