"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { ResumeListItem } from "@/lib/resume-schema";
import { revalidateResumes } from "@/lib/use-dashboard-resources";

interface ResumePreviewModalProps {
  resume: ResumeListItem | null;
  onClose: () => void;
  onReparse: (resumeId: string) => Promise<void>;
  isReparsing: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ResumePreviewModal({
  resume,
  onClose,
  onReparse,
  isReparsing,
}: ResumePreviewModalProps) {
  const [activeTab, setActiveTab] = useState<"structured" | "file">(
    "structured",
  );
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<{
    message: string;
    notFound: boolean;
  } | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfAttempt, setPdfAttempt] = useState(0);

  const resumeId = resume?.id ?? null;
  const isPdf = resume?.mimeType === "application/pdf";

  useEffect(() => {
    if (!resume) return;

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
  }, [resume, onClose]);

  // Fetch PDF bytes cleanly before mounting the iframe so HTTP errors (e.g. 404/500)
  // never render raw JSON inside the browser's iframe viewer.
  useEffect(() => {
    if (!resumeId || !isPdf || activeTab !== "file" || pdfBlobUrl) return;

    const controller = new AbortController();
    let cancelled = false;

    async function loadPdf() {
      setPdfLoading(true);
      setPdfError(null);
      try {
        const response = await fetch(`/api/resumes/${resumeId}/file`, {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          if (cancelled) return;

          const notFound = response.status === 404;
          if (notFound) {
            void revalidateResumes();
          }
          setPdfError({
            message: notFound
              ? "This resume file is no longer available."
              : (payload.error ?? "Unable to load the PDF file."),
            notFound,
          });
          return;
        }

        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.toLowerCase().includes("application/pdf")) {
          if (cancelled) return;
          setPdfError({
            message: "Unable to preview this file as a PDF.",
            notFound: false,
          });
          return;
        }

        const blob = await response.blob();
        if (cancelled) return;
        const objectUrl = URL.createObjectURL(blob);
        setPdfBlobUrl(objectUrl);
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setPdfError({
          message: "Network error while loading the PDF file.",
          notFound: false,
        });
      } finally {
        if (!cancelled) {
          setPdfLoading(false);
        }
      }
    }

    void loadPdf();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [resumeId, isPdf, activeTab, pdfBlobUrl, pdfAttempt]);

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) {
        URL.revokeObjectURL(pdfBlobUrl);
      }
    };
  }, [pdfBlobUrl]);

  if (!resume) return null;

  const fileUrl = `/api/resumes/${resume.id}/file`;
  const pdfViewerUrl = pdfBlobUrl ? `${pdfBlobUrl}#navpanes=0&view=FitH` : null;
  const downloadUrl = `/api/resumes/${resume.id}/file?download=1`;
  const data = resume.parsedData;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resume-preview-title"
    >
      <button
        type="button"
        aria-label="Close resume preview"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
      />

      <div className="relative z-10 flex max-h-[88svh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-rule bg-surface text-ink shadow-[0_24px_64px_-20px_rgba(20,20,19,0.45)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id="resume-preview-title"
              className="truncate text-base font-semibold tracking-[-0.02em] text-ink"
            >
              {resume.fileName}
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              {isPdf ? "PDF" : "DOCX"}, {formatBytes(resume.sizeBytes)}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!pdfError?.notFound ? (
              <a
                href={downloadUrl}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rule bg-surface-subtle px-3 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
              >
                <Download className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Download</span>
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

        {/* Clean underline tab bar */}
        <div
          role="tablist"
          aria-label="Resume view mode"
          className="flex items-center gap-6 border-b border-rule px-5 sm:px-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "structured"}
            onClick={() => setActiveTab("structured")}
            className={cn(
              "-mb-px cursor-pointer border-b-2 py-2.5 text-xs font-medium transition-colors",
              activeTab === "structured"
                ? "border-ink font-semibold text-ink"
                : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            Structured profile
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "file"}
            onClick={() => setActiveTab("file")}
            className={cn(
              "-mb-px cursor-pointer border-b-2 py-2.5 text-xs font-medium transition-colors",
              activeTab === "file"
                ? "border-ink font-semibold text-ink"
                : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            Original file
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {activeTab === "structured" ? (
            resume.parseStatus === "processing" ? (
              <div className="flex flex-col items-start gap-3 py-10">
                <div className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                  <Loader2
                    className="size-4 animate-spin text-signal"
                    aria-hidden="true"
                  />
                  <span>Reading your resume…</span>
                </div>
                <p className="max-w-md text-xs leading-relaxed text-ink-muted">
                  We&apos;re organizing your experience, projects, and skills
                  for the interviewer. This window updates automatically once
                  it&apos;s ready.
                </p>
                {isPdf ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab("file")}
                    className="cursor-pointer text-xs font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
                  >
                    View original file
                  </button>
                ) : null}
              </div>
            ) : resume.parseStatus === "failed" || !data ? (
              <div className="space-y-3 py-8">
                <div className="inline-flex items-center gap-2 text-sm font-medium text-danger-ink">
                  <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                  <span>Couldn&apos;t read this resume</span>
                </div>
                {resume.parseError ? (
                  <p className="max-w-lg text-xs leading-relaxed text-ink-muted">
                    {resume.parseError}
                  </p>
                ) : null}
                <button
                  type="button"
                  disabled={isReparsing}
                  onClick={() => void onReparse(resume.id)}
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
                {/* Name & Summary */}
                {data.name || data.summary ? (
                  <div className="space-y-2">
                    {data.name ? (
                      <h3 className="text-lg font-semibold tracking-[-0.02em] text-ink">
                        {data.name}
                      </h3>
                    ) : null}
                    {data.summary ? (
                      <p className="max-w-2xl text-xs leading-relaxed text-ink-muted">
                        {data.summary}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {/* Experience */}
                {data.experience.length > 0 ? (
                  <section className="space-y-4 border-t border-rule pt-5">
                    <h4 className="text-xs font-semibold text-ink">
                      Experience
                    </h4>
                    <div className="space-y-5">
                      {data.experience.map((exp, idx) => (
                        <div key={`${exp.company}-${idx}`} className="space-y-1.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div>
                              <span className="text-sm font-semibold text-ink">
                                {exp.company}
                              </span>
                              {exp.role ? (
                                <span className="ml-2 text-xs text-ink-muted">
                                  {exp.role}
                                </span>
                              ) : null}
                            </div>
                            {exp.startDate || exp.endDate ? (
                              <span className="text-xs text-ink-muted">
                                {[exp.startDate, exp.endDate]
                                  .filter(Boolean)
                                  .join(" – ")}
                              </span>
                            ) : null}
                          </div>

                          {exp.highlights.length > 0 ? (
                            <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted">
                              {exp.highlights.map((point, pIdx) => (
                                <li key={pIdx}>{point}</li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {/* Projects */}
                {data.projects.length > 0 ? (
                  <section className="space-y-3 border-t border-rule pt-5">
                    <h4 className="text-xs font-semibold text-ink">Projects</h4>
                    <div className="space-y-4">
                      {data.projects.map((proj, idx) => (
                        <div key={`${proj.name}-${idx}`} className="space-y-1.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-sm font-semibold text-ink">
                              {proj.name}
                            </span>
                            {proj.technologies.length > 0 ? (
                              <span className="text-xs text-ink-muted">
                                {proj.technologies.join(", ")}
                              </span>
                            ) : null}
                          </div>
                          {proj.description ? (
                            <p className="text-xs leading-relaxed text-ink-muted">
                              {proj.description}
                            </p>
                          ) : null}
                          {proj.highlights.length > 0 ? (
                            <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted">
                              {proj.highlights.map((point, pIdx) => (
                                <li key={pIdx}>{point}</li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {/* Achievements */}
                {data.achievements.length > 0 ? (
                  <section className="space-y-2 border-t border-rule pt-5">
                    <h4 className="text-xs font-semibold text-ink">
                      Achievements
                    </h4>
                    <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted">
                      {data.achievements.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {/* Skills */}
                {data.skills.length > 0 ? (
                  <section className="space-y-2 border-t border-rule pt-5">
                    <h4 className="text-xs font-semibold text-ink">Skills</h4>
                    <p className="max-w-2xl text-xs leading-relaxed text-ink-muted">
                      {data.skills.join(", ")}
                    </p>
                  </section>
                ) : null}

                {/* Education */}
                {data.education.length > 0 ? (
                  <section className="space-y-2.5 border-t border-rule pt-5">
                    <h4 className="text-xs font-semibold text-ink">
                      Education
                    </h4>
                    <div className="space-y-2">
                      {data.education.map((edu, idx) => (
                        <div
                          key={`${edu.institution}-${idx}`}
                          className="flex flex-wrap items-baseline justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-ink">
                              {edu.institution}
                            </span>
                            {edu.degree || edu.field ? (
                              <span className="ml-2 text-ink-muted">
                                {[edu.degree, edu.field]
                                  .filter(Boolean)
                                  .join(", ")}
                              </span>
                            ) : null}
                          </div>
                          {edu.graduationDate ? (
                            <span className="text-ink-muted">
                              {edu.graduationDate}
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {/* Other details */}
                {data.otherDetails.length > 0 ? (
                  <section className="space-y-2 border-t border-rule pt-5">
                    <h4 className="text-xs font-semibold text-ink">
                      Other details
                    </h4>
                    <dl className="space-y-1.5 text-xs">
                      {data.otherDetails.map((detail, idx) => (
                        <div key={`${detail.label}-${idx}`} className="flex gap-2">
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
            )
          ) : isPdf ? (
            pdfError ? (
              <div className="space-y-3 py-8">
                <div className="inline-flex items-center gap-2 text-sm font-medium text-danger-ink">
                  <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                  <span>{pdfError.message}</span>
                </div>
                <p className="max-w-md text-xs leading-relaxed text-ink-muted">
                  {pdfError.notFound
                    ? "It may have been deleted in another tab or window. Close this preview to see your updated library."
                    : "Try loading the original file again, or download it directly."}
                </p>
                {!pdfError.notFound ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPdfError(null);
                      setPdfAttempt((n) => n + 1);
                    }}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-rule bg-surface-subtle px-3 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    <span>Try again</span>
                  </button>
                ) : null}
              </div>
            ) : pdfLoading || !pdfViewerUrl ? (
              <div className="flex h-[62svh] flex-col items-center justify-center gap-2 rounded-lg border border-rule bg-canvas text-xs text-ink-muted">
                <Loader2
                  className="size-4 animate-spin text-signal"
                  aria-hidden="true"
                />
                <span>Loading PDF…</span>
              </div>
            ) : (
              <div className="space-y-3">
                <iframe
                  src={pdfViewerUrl}
                  title={resume.fileName}
                  className="h-[62svh] w-full rounded-lg border border-rule bg-canvas"
                />
                <div className="flex justify-end">
                  <a
                    href={fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted underline decoration-rule underline-offset-4 hover:text-ink hover:decoration-ink"
                  >
                    <span>Open PDF in new tab</span>
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-2.5 py-8">
              <p className="text-sm font-medium text-ink">
                Word documents can&apos;t be previewed inline
              </p>
              <p className="max-w-md text-xs leading-relaxed text-ink-muted">
                Your structured profile is available in the first tab, or
                download the original file to open it in Word, Pages, or Google
                Docs.
              </p>
              <a
                href={downloadUrl}
                className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
              >
                <Download className="size-3.5" aria-hidden="true" />
                <span>Download DOCX</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
