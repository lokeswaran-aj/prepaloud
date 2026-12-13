"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Eye,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { ResumePreviewModal } from "@/components/dashboard/resume-preview-modal";
import { cn } from "@/lib/cn";
import {
  MAX_RESUME_BYTES,
  type ResumeListItem,
} from "@/lib/resume-schema";

interface ResumesPanelProps {
  initialResumes: ResumeListItem[];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatUploadedDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function summarizeParsed(resume: ResumeListItem): string | null {
  const data = resume.parsedData;
  if (!data) return null;

  const companies = Array.from(
    new Set(data.experience.map((e) => e.company.trim()).filter(Boolean)),
  ).slice(0, 3);

  if (companies.length > 0) {
    return companies.join(", ");
  }

  return data.name?.trim() || null;
}

export function ResumesPanel({ initialResumes }: ResumesPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [resumes, setResumes] = useState<ResumeListItem[]>(initialResumes);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const hasProcessing = resumes.some((r) => r.parseStatus === "processing");
  const activePreview =
    previewId ? (resumes.find((r) => r.id === previewId) ?? null) : null;

  const fetchResumes = useCallback(async () => {
    try {
      const response = await fetch("/api/resumes", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { resumes: ResumeListItem[] };
      setResumes(data.resumes);
    } catch {
      // Ignore transient poll errors; next tick will retry
    }
  }, []);

  useEffect(() => {
    if (!hasProcessing) return;
    const interval = window.setInterval(() => {
      void fetchResumes();
    }, 3_000);
    return () => window.clearInterval(interval);
  }, [hasProcessing, fetchResumes]);

  async function uploadFile(file: File) {
    setError(null);

    if (file.size > MAX_RESUME_BYTES) {
      setError("File exceeds 5 MB. Choose a smaller PDF or DOCX.");
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/resumes", {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json()) as {
        resume?: ResumeListItem;
        error?: string;
      };

      if (!response.ok || !payload.resume) {
        setError(payload.error ?? "Upload failed. Please try again.");
        return;
      }

      const uploaded = payload.resume;
      setResumes((prev) => {
        const next = [uploaded, ...prev];
        return next.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      });
    } catch {
      setError("Network error while uploading. Please try again.");
    } finally {
      setIsUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void uploadFile(file);
    }
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void uploadFile(file);
    }
  }

  async function handleSetDefault(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/resumes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "Could not update default resume.");
        return;
      }

      setResumes((prev) =>
        prev
          .map((item) => ({ ...item, isDefault: item.id === id }))
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault)),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/resumes/${id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "Could not delete resume.");
        return;
      }

      if (previewId === id) {
        setPreviewId(null);
      }
      await fetchResumes();
    } finally {
      setBusyId(null);
    }
  }

  async function handleReparse(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/resumes/${id}/reparse`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        resume?: ResumeListItem;
        error?: string;
      };

      if (!response.ok || !payload.resume) {
        setError(payload.error ?? "Could not restart extraction.");
        return;
      }

      const updated = payload.resume;
      setResumes((prev) =>
        prev.map((item) => (item.id === id ? updated : item)),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Upload dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed bg-surface p-5 transition-colors sm:flex-row sm:items-center",
          isDragging ? "border-ink bg-surface-subtle" : "border-rule",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Upload resume file"
        />

        <div>
          <h2 className="text-sm font-semibold text-ink">Upload a resume</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Drop a PDF or DOCX (up to 5 MB). We&apos;ll read it in the
            background while you keep working.
          </p>
          {error ? (
            <p role="alert" className="mt-2 text-xs font-medium text-danger-ink">
              {error}
            </p>
          ) : null}
        </div>

        <button
          type="button"
          disabled={isUploading}
          onClick={() => inputRef.current?.click()}
          className="button--brand inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:opacity-60 sm:w-auto"
        >
          {isUploading ? (
            <>
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>Uploading…</span>
            </>
          ) : (
            <>
              <Upload className="size-3.5" aria-hidden="true" />
              <span>Choose file</span>
            </>
          )}
        </button>
      </div>

      {/* Saved resumes ledger */}
      <section aria-labelledby="uploaded-resumes-heading">
        <div className="flex items-baseline justify-between border-b border-rule pb-3">
          <h2
            id="uploaded-resumes-heading"
            className="text-sm font-semibold text-ink"
          >
            Your library
          </h2>
          {resumes.length > 0 ? (
            <span className="text-xs text-ink-muted">
              {resumes.length} {resumes.length === 1 ? "file" : "files"}
            </span>
          ) : null}
        </div>

        {resumes.length === 0 ? (
          <div className="py-8">
            <p className="text-sm font-medium text-ink">
              No resumes uploaded yet
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
              Keep separate versions for different roles and pick one before
              each screening call.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-rule">
            {resumes.map((item) => {
              const isBusy = busyId === item.id;
              const summary = summarizeParsed(item);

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
                        {item.fileName}
                      </span>

                      {item.isDefault ? (
                        <span className="rounded-md border border-rule bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink">
                          Default
                        </span>
                      ) : null}

                      {item.parseStatus === "processing" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-signal-ink dark:text-signal-bright">
                          <Loader2
                            className="size-3 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Reading resume…</span>
                        </span>
                      ) : item.parseStatus === "failed" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-danger-ink">
                          <AlertCircle className="size-3" aria-hidden="true" />
                          <span>Couldn&apos;t read file</span>
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-1 truncate text-xs text-ink-muted">
                      {summary
                        ? summary
                        : `${formatBytes(item.sizeBytes)}, uploaded ${formatUploadedDate(item.createdAt)}`}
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

                    {!item.isDefault ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSetDefault(item.id)}
                        className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-rule bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink-muted disabled:opacity-60"
                      >
                        Set default
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setPreviewId(item.id)}
                      aria-label={`View ${item.fileName}`}
                      title="View resume"
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-rule bg-surface text-ink-muted transition-colors hover:border-ink-muted hover:text-ink"
                    >
                      <Eye className="size-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(item.id)}
                      aria-label={`Delete ${item.fileName}`}
                      title="Delete resume"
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

      <ResumePreviewModal
        key={activePreview?.id ?? "closed"}
        resume={activePreview}
        onClose={() => setPreviewId(null)}
        onReparse={handleReparse}
        isReparsing={activePreview ? busyId === activePreview.id : false}
      />
    </div>
  );
}
