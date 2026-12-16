"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  Loader2,
  Mic,
  RefreshCw,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AudioDeviceCheck } from "@/components/dashboard/audio-device-check";
import { JobPreviewModal } from "@/components/dashboard/job-preview-modal";
import { ResumePreviewModal } from "@/components/dashboard/resume-preview-modal";
import { cn } from "@/lib/cn";
import {
  getUnsupportedJobPortal,
  getUnsupportedPortalMessage,
  MIN_JOB_TEXT_CHARS,
  type JobListItem,
} from "@/lib/job-schema";
import {
  MAX_RESUME_BYTES,
  type ResumeListItem,
} from "@/lib/resume-schema";
import {
  formatInterviewDifficulty,
  formatInterviewMode,
  INTERVIEW_DIFFICULTY_OPTIONS,
  INTERVIEW_DURATION_OPTIONS,
  INTERVIEW_MODE_OPTIONS,
  saveSessionHandoff,
} from "@/lib/session-handoff";
import {
  DEFAULT_INTERVIEW_DIFFICULTY,
  DEFAULT_INTERVIEW_MODE,
  DEFAULT_SESSION_DURATION_SEC,
  type InterviewDifficulty,
  type InterviewMode,
  type SessionConnectionInfo,
  type SessionDetailItem,
} from "@/lib/session-schema";
import {
  revalidateSessions,
  useLiveJobs,
  useLiveResumes,
} from "@/lib/use-dashboard-resources";

type StepNumber = 1 | 2 | 3;

const STEPS = [
  { num: 1, label: "1. Resume" },
  { num: 2, label: "2. Job description" },
  { num: 3, label: "3. Format & audio" },
  { num: 4, label: "4. Interview" },
] as const;

interface InterviewSetupWizardProps {
  initialResumes: ResumeListItem[];
  initialJobs: JobListItem[];
}

function summarizeJobSubtitle(job: JobListItem): string {
  const parts = [job.company, job.location].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  if (job.sourceUrl) {
    try {
      return new URL(job.sourceUrl).hostname.replace(/^www\./, "");
    } catch {
      return "Imported link";
    }
  }
  return "Pasted description";
}

export function InterviewSetupWizard({
  initialResumes,
  initialJobs,
}: InterviewSetupWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<StepNumber>(1);

  // Step 1 — Resume selection & inline upload (backed by shared live store)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { data: resumes, setData: setResumes } = useLiveResumes(initialResumes);
  const [selectedResumeId, setSelectedResumeId] = useState<string | null>(
    () =>
      initialResumes.find((r) => r.isDefault)?.id ??
      initialResumes[0]?.id ??
      null,
  );
  const [isUploading, setIsUploading] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [isReparsing, setIsReparsing] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 2 — Saved jobs + inline import/paste (backed by shared live store)
  const { data: jobs, setData: setJobs } = useLiveJobs(initialJobs);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(
    () =>
      initialJobs.find((j) => j.parseStatus === "ready")?.id ??
      initialJobs[0]?.id ??
      null,
  );
  const [userWantsAddJob, setUserWantsAddJob] = useState(false);
  const [manualJdMode, setManualJdMode] = useState(false);
  const [jobUrl, setJobUrl] = useState("");
  const [manualRole, setManualRole] = useState("");
  const [manualJd, setManualJd] = useState("");
  const [isSavingJob, setIsSavingJob] = useState(false);
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);
  const [isReparsingJob, setIsReparsingJob] = useState(false);

  // Step 3 — Interview format, audio check & session launch
  const [interviewMode, setInterviewMode] = useState<InterviewMode>(
    DEFAULT_INTERVIEW_MODE,
  );
  const [interviewDifficulty, setInterviewDifficulty] =
    useState<InterviewDifficulty>(DEFAULT_INTERVIEW_DIFFICULTY);
  const [targetDurationSec, setTargetDurationSec] = useState<number>(
    DEFAULT_SESSION_DURATION_SEC,
  );
  const [micReady, setMicReady] = useState(false);
  const [selectedDevices, setSelectedDevices] = useState<{
    micDeviceId: string;
    speakerDeviceId: string;
  }>({ micDeviceId: "", speakerDeviceId: "" });
  const [isStartingSession, setIsStartingSession] = useState(false);
  const [roomNotice, setRoomNotice] = useState<string | null>(null);

  // Reset transient modals/errors when Next.js `<Activity>` hides this route
  useLayoutEffect(() => {
    return () => {
      setPreviewId(null);
      setPreviewJobId(null);
      setStepError(null);
      setRoomNotice(null);
      setIsStartingSession(false);
    };
  }, []);

  const effectiveSelectedResumeId =
    selectedResumeId && resumes.some((r) => r.id === selectedResumeId)
      ? selectedResumeId
      : (resumes.find((r) => r.isDefault)?.id ?? resumes[0]?.id ?? null);
  const selectedResume =
    resumes.find((r) => r.id === effectiveSelectedResumeId) ?? null;
  const activePreview =
    previewId ? (resumes.find((r) => r.id === previewId) ?? null) : null;

  const effectiveSelectedJobId =
    selectedJobId && jobs.some((j) => j.id === selectedJobId)
      ? selectedJobId
      : (jobs.find((j) => j.parseStatus === "ready")?.id ??
        jobs[0]?.id ??
        null);
  const selectedJob =
    jobs.find((j) => j.id === effectiveSelectedJobId) ?? null;
  const activeJobPreview =
    previewJobId ? (jobs.find((j) => j.id === previewJobId) ?? null) : null;
  const showAddJob = jobs.length === 0 || userWantsAddJob;

  // Guard against stepping past a resume/job that was deleted on another route
  const activeStep: StepNumber =
    step > 1 && (!selectedResume || selectedResume.parseStatus !== "ready")
      ? 1
      : step === 3 && (!selectedJob || selectedJob.parseStatus !== "ready")
        ? 2
        : step;

  async function handleResumeUpload(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    if (!file) return;

    setStepError(null);
    if (file.size > MAX_RESUME_BYTES) {
      setStepError("File exceeds 5 MB. Choose a smaller PDF or DOCX.");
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
        setStepError(payload.error ?? "Upload failed. Please try again.");
        return;
      }

      const uploaded = payload.resume;
      setResumes((prev) => {
        const next = [uploaded, ...prev];
        return next.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      });
      setSelectedResumeId(uploaded.id);
      router.refresh();
    } catch {
      setStepError("Network error while uploading. Please try again.");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleReparse(id: string) {
    setIsReparsing(true);
    setStepError(null);
    try {
      const response = await fetch(`/api/resumes/${id}/reparse`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        resume?: ResumeListItem;
        error?: string;
      };
      if (response.ok && payload.resume) {
        const updated = payload.resume;
        setResumes((prev) =>
          prev.map((item) => (item.id === id ? updated : item)),
        );
        router.refresh();
      } else {
        setStepError(payload.error ?? "Could not restart resume extraction.");
      }
    } finally {
      setIsReparsing(false);
    }
  }

  function handleNextFromResume() {
    if (!selectedResume) {
      setStepError("Select or upload a resume to continue.");
      return;
    }
    if (selectedResume.parseStatus === "processing") {
      setStepError(
        "Still reading your resume. Continue will unlock automatically in a few seconds.",
      );
      return;
    }
    if (selectedResume.parseStatus === "failed") {
      setStepError(
        "Couldn't read this resume. Try again or select another resume.",
      );
      return;
    }
    setStepError(null);
    setStep(2);
  }

  async function handleSaveInlineJob() {
    setStepError(null);

    if (!manualJdMode) {
      if (!jobUrl.trim()) {
        setStepError(
          "Enter a job posting URL or paste the description instead.",
        );
        return;
      }
      const blocked = getUnsupportedJobPortal(jobUrl);
      if (blocked) {
        setStepError(getUnsupportedPortalMessage(blocked));
        return;
      }
    } else if (manualJd.trim().length < MIN_JOB_TEXT_CHARS) {
      setStepError("Paste at least a few sentences of the job description.");
      return;
    }

    setIsSavingJob(true);
    try {
      const body = !manualJdMode
        ? { sourceType: "url" as const, url: jobUrl.trim() }
        : {
            sourceType: "manual" as const,
            title: manualRole.trim() || undefined,
            rawText: manualJd.trim(),
          };

      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        job?: JobListItem;
        error?: string;
      };

      if (!response.ok || !payload.job) {
        setStepError(payload.error ?? "Could not save this job posting.");
        return;
      }

      const created = payload.job;
      setJobs((prev) => [created, ...prev]);
      setSelectedJobId(created.id);
      setUserWantsAddJob(false);
      setJobUrl("");
      setManualRole("");
      setManualJd("");
      router.refresh();
    } catch {
      setStepError("Network error while saving job posting. Try again.");
    } finally {
      setIsSavingJob(false);
    }
  }

  async function handleReparseJob(id: string) {
    setIsReparsingJob(true);
    setStepError(null);
    try {
      const response = await fetch(`/api/jobs/${id}/reparse`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        job?: JobListItem;
        error?: string;
      };
      if (response.ok && payload.job) {
        const updated = payload.job;
        setJobs((prev) =>
          prev.map((item) => (item.id === id ? updated : item)),
        );
        router.refresh();
      } else {
        setStepError(payload.error ?? "Could not restart reading this posting.");
      }
    } finally {
      setIsReparsingJob(false);
    }
  }

  function handleNextFromJob() {
    if (showAddJob) {
      void handleSaveInlineJob();
      return;
    }
    if (!selectedJob) {
      setStepError("Select or add a job posting to continue.");
      return;
    }
    if (selectedJob.parseStatus === "processing") {
      setStepError(
        "Still reading the job posting. Continue will unlock automatically in a few seconds.",
      );
      return;
    }
    if (selectedJob.parseStatus === "failed") {
      setStepError(
        "Couldn't read this job posting. Try again or add another posting.",
      );
      return;
    }
    setStepError(null);
    setStep(3);
  }

  async function handleJoinInterview() {
    if (!selectedResume || !selectedJob || isStartingSession) {
      return;
    }

    setRoomNotice(null);
    setIsStartingSession(true);

    try {
      const response = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeId: selectedResume.id,
          jobId: selectedJob.id,
          targetDurationSec,
          mode: interviewMode,
          difficulty: interviewDifficulty,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        session?: SessionDetailItem;
        connection?: SessionConnectionInfo;
        error?: string;
      };

      if (!response.ok || !payload.session || !payload.connection) {
        setRoomNotice(
          payload.error ??
            "Could not start the screening room. Check that your voice service is running and try again.",
        );
        setIsStartingSession(false);
        return;
      }

      saveSessionHandoff(payload.session.id, {
        connection: payload.connection,
        micDeviceId: selectedDevices.micDeviceId || undefined,
        speakerDeviceId: selectedDevices.speakerDeviceId || undefined,
      });

      void revalidateSessions();
      router.refresh();
      router.push(`/app/sessions/${payload.session.id}/live`);
    } catch {
      setRoomNotice(
        "Network error while creating your interview room. Please try again.",
      );
      setIsStartingSession(false);
    }
  }

  const jobSummary = selectedJob
    ? [selectedJob.company, selectedJob.title].filter(Boolean).join(", ")
    : "Job posting";

  const selectedIsProcessing = selectedResume?.parseStatus === "processing";
  const selectedFailed = selectedResume?.parseStatus === "failed";
  const selectedJobIsProcessing =
    !showAddJob && selectedJob?.parseStatus === "processing";
  const selectedJobFailed =
    !showAddJob && selectedJob?.parseStatus === "failed";
  const unsupportedJobPortal =
    activeStep === 2 && showAddJob && !manualJdMode
      ? getUnsupportedJobPortal(jobUrl)
      : null;
  const visibleStep2Error = unsupportedJobPortal
    ? getUnsupportedPortalMessage(unsupportedJobPortal)
    : stepError;

  return (
    <div className="space-y-7">
      {/* Top breadcrumb */}
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/app"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Overview</span>
        </Link>

        <span className="text-xs font-medium text-ink-muted">
          Step {activeStep} of 4
        </span>
      </div>

      {/* 4-step sequence indicator */}
      <ol
        aria-label="Interview setup progress"
        className="grid grid-cols-4 gap-2"
      >
        {STEPS.map((item) => {
          const isDone = item.num < activeStep;
          const isCurrent = item.num === activeStep;
          return (
            <li key={item.num} className="space-y-1.5">
              <div
                className={cn(
                  "h-1 rounded-full transition-colors",
                  isDone ? "bg-ink" : isCurrent ? "bg-signal" : "bg-rule",
                )}
              />
              <span
                className={cn(
                  "block truncate text-xs font-medium",
                  isCurrent ? "font-semibold text-ink" : "text-ink-muted",
                )}
              >
                {item.label}
              </span>
            </li>
          );
        })}
      </ol>

      {/* STEP 1: RESUME */}
      {activeStep === 1 ? (
        <section className="space-y-5">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-ink">
              Select your resume
            </h1>
            <p className="mt-1 max-w-xl text-sm text-ink-muted">
              The interviewer reads your resume before the call so follow-up
              questions stay grounded in your real work.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={handleResumeUpload}
            className="sr-only"
            aria-label="Upload resume"
          />

          {resumes.length > 0 ? (
            <div
              className="space-y-2.5"
              role="radiogroup"
              aria-label="Saved resumes"
            >
              {resumes.map((item) => {
                const isSelected = item.id === effectiveSelectedResumeId;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-xl border bg-surface px-4 py-3.5 transition-colors",
                      isSelected
                        ? "border-ink ring-1 ring-ink"
                        : "border-rule hover:border-ink-muted",
                    )}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => {
                        setSelectedResumeId(item.id);
                        setStepError(null);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded-full border",
                          isSelected ? "border-ink" : "border-rule",
                        )}
                      >
                        {isSelected ? (
                          <span className="size-2 rounded-full bg-ink" />
                        ) : null}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-ink">
                            {item.fileName}
                          </span>
                          {item.isDefault ? (
                            <span className="rounded-md border border-rule bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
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
                              <AlertCircle
                                className="size-3"
                                aria-hidden="true"
                              />
                              <span>Couldn&apos;t read file</span>
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink-muted">
                          {item.parsedData?.experience.length
                            ? Array.from(
                                new Set(
                                  item.parsedData.experience
                                    .map((e) => e.company.trim())
                                    .filter(Boolean),
                                ),
                              )
                                .slice(0, 3)
                                .join(", ")
                            : `${item.mimeType === "application/pdf" ? "PDF" : "DOCX"}, ${
                                item.sizeBytes < 1024 * 1024
                                  ? `${Math.max(1, Math.round(item.sizeBytes / 1024))} KB`
                                  : `${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                              }`}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.parseStatus === "failed" ? (
                        <button
                          type="button"
                          disabled={isReparsing}
                          onClick={() => void handleReparse(item.id)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-rule bg-surface-subtle px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink-muted disabled:opacity-60"
                        >
                          <RefreshCw
                            className={cn(
                              "size-3.5",
                              isReparsing && "animate-spin",
                            )}
                            aria-hidden="true"
                          />
                          <span>Try again</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => setPreviewId(item.id)}
                        aria-label={`View ${item.fileName}`}
                        title="View resume"
                        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rule bg-surface-subtle text-ink-muted transition-colors hover:border-ink-muted hover:text-ink"
                      >
                        <Eye className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="flex items-center justify-between pt-1 text-xs text-ink-muted">
                <span>Want to use a different version?</span>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink disabled:opacity-60"
                >
                  {isUploading ? "Uploading…" : "Upload a new resume"}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-rule bg-surface p-6 sm:flex-row sm:items-center sm:p-7">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Upload a resume (PDF or DOCX)
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Up to 5 MB. It will be saved to your library for future calls.
                </p>
              </div>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="button--brand inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:opacity-60 sm:w-auto"
              >
                {isUploading ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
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
          )}

          {stepError ? (
            <p role="alert" className="text-xs font-medium text-danger-ink">
              {stepError}
            </p>
          ) : null}

          <div className="flex items-center justify-between border-t border-rule pt-5">
            <Link
              href="/app"
              className="inline-flex h-9 items-center rounded-lg border border-rule bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
            >
              Cancel
            </Link>
            <button
              type="button"
              disabled={
                !selectedResume ||
                selectedIsProcessing ||
                selectedFailed ||
                isUploading
              }
              onClick={handleNextFromResume}
              className="button--brand inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {selectedIsProcessing ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Reading resume…</span>
                </>
              ) : (
                <span>Continue</span>
              )}
            </button>
          </div>
        </section>
      ) : null}

      {/* STEP 2: JOB DESCRIPTION */}
      {activeStep === 2 ? (
        <section className="space-y-5">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-ink">
              {jobs.length > 0 && !showAddJob
                ? "Select a job posting"
                : "Add the job description"}
            </h1>
            <p className="mt-1 max-w-xl text-sm text-ink-muted">
              {jobs.length > 0 && !showAddJob
                ? "Pick a saved role or add a new link so questions match the requirements."
                : "Paste a job link to import requirements automatically, or paste the description directly."}
            </p>
          </div>

          {jobs.length > 0 && !showAddJob ? (
            <div
              className="space-y-2.5"
              role="radiogroup"
              aria-label="Saved job postings"
            >
              {jobs.map((item) => {
                const isSelected = item.id === effectiveSelectedJobId;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-xl border bg-surface px-4 py-3.5 transition-colors",
                      isSelected
                        ? "border-ink ring-1 ring-ink"
                        : "border-rule hover:border-ink-muted",
                    )}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => {
                        setSelectedJobId(item.id);
                        setStepError(null);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded-full border",
                          isSelected ? "border-ink" : "border-rule",
                        )}
                      >
                        {isSelected ? (
                          <span className="size-2 rounded-full bg-ink" />
                        ) : null}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-ink">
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
                              <AlertCircle
                                className="size-3"
                                aria-hidden="true"
                              />
                              <span>Couldn&apos;t read posting</span>
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink-muted">
                          {summarizeJobSubtitle(item)}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.parseStatus === "failed" ? (
                        <button
                          type="button"
                          disabled={isReparsingJob}
                          onClick={() => void handleReparseJob(item.id)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-rule bg-surface-subtle px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink-muted disabled:opacity-60"
                        >
                          <RefreshCw
                            className={cn(
                              "size-3.5",
                              isReparsingJob && "animate-spin",
                            )}
                            aria-hidden="true"
                          />
                          <span>Try again</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => setPreviewJobId(item.id)}
                        aria-label={`View ${item.title}`}
                        title="View job posting"
                        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rule bg-surface-subtle text-ink-muted transition-colors hover:border-ink-muted hover:text-ink"
                      >
                        <Eye className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="flex items-center justify-between pt-1 text-xs text-ink-muted">
                <span>Preparing for a different role?</span>
                <button
                  type="button"
                  onClick={() => {
                    setUserWantsAddJob(true);
                    setStepError(null);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink"
                >
                  Add a new job
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-rule bg-surface p-5">
                {!manualJdMode ? (
                  <div className="space-y-3.5">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="wizard-job-url"
                        className="block text-sm font-semibold text-ink"
                      >
                        Job posting URL
                      </label>
                      <input
                        id="wizard-job-url"
                        type="url"
                        aria-invalid={Boolean(visibleStep2Error)}
                        value={jobUrl}
                        onChange={(e) => {
                          setJobUrl(e.target.value);
                          setStepError(null);
                        }}
                        placeholder="https://jobs.lever.co/company/role-id"
                        className={cn(
                          "h-10 w-full rounded-lg border bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none",
                          visibleStep2Error
                            ? "border-danger-ink/70 focus:border-danger-ink"
                            : "border-rule focus:border-ink",
                        )}
                      />
                      {visibleStep2Error ? (
                        <p
                          role="alert"
                          className="text-xs font-medium text-danger-ink"
                        >
                          {visibleStep2Error}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3 text-xs text-ink-muted">
                      <span>Listing behind a login wall?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setManualJdMode(true);
                          setStepError(null);
                        }}
                        className="cursor-pointer font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
                      >
                        Paste job description instead
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">
                        Paste job description
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setManualJdMode(false);
                          setStepError(null);
                        }}
                        className="cursor-pointer text-xs font-medium text-ink-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                      >
                        Import from link instead
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="wizard-manual-role"
                        className="block text-xs font-semibold text-ink"
                      >
                        Company and role title (optional)
                      </label>
                      <input
                        id="wizard-manual-role"
                        type="text"
                        value={manualRole}
                        onChange={(e) => setManualRole(e.target.value)}
                        placeholder="Stripe, Senior Frontend Engineer"
                        className="h-10 w-full rounded-lg border border-rule bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="wizard-manual-jd"
                        className="block text-xs font-semibold text-ink"
                      >
                        Job description
                      </label>
                      <textarea
                        id="wizard-manual-jd"
                        rows={5}
                        value={manualJd}
                        onChange={(e) => {
                          setManualJd(e.target.value);
                          setStepError(null);
                        }}
                        placeholder="Paste the job description text here"
                        className="w-full rounded-lg border border-rule bg-surface-subtle px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink"
                      />
                    </div>
                  </div>
                )}
              </div>

              {jobs.length > 0 ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setUserWantsAddJob(false);
                      setStepError(null);
                    }}
                    className="cursor-pointer text-xs font-medium text-ink-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                  >
                    Back to saved jobs
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {visibleStep2Error && !(showAddJob && !manualJdMode) ? (
            <p role="alert" className="text-xs font-medium text-danger-ink">
              {visibleStep2Error}
            </p>
          ) : null}

          <div className="flex items-center justify-between border-t border-rule pt-5">
            <button
              type="button"
              onClick={() => {
                setStepError(null);
                setStep(1);
              }}
              className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-rule bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
            >
              Back
            </button>
            <button
              type="button"
              disabled={
                isSavingJob ||
                (!showAddJob && !selectedJob) ||
                selectedJobIsProcessing ||
                selectedJobFailed ||
                Boolean(unsupportedJobPortal)
              }
              onClick={handleNextFromJob}
              className="button--brand inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSavingJob ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>{manualJdMode ? "Saving…" : "Importing…"}</span>
                </>
              ) : selectedJobIsProcessing ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Reading posting…</span>
                </>
              ) : (
                <span>
                  {showAddJob
                    ? manualJdMode
                      ? "Save job"
                      : "Import link"
                    : "Continue"}
                </span>
              )}
            </button>
          </div>
        </section>
      ) : null}

      {/* STEP 3: FORMAT & AUDIO CHECK */}
      {activeStep === 3 ? (
        <section className="space-y-7">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-ink">
              Configure your interview
            </h1>
            <p className="mt-1 max-w-xl text-sm text-ink-muted">
              Choose the round focus, length, and interviewer bar, then verify
              your microphone and speakers.
            </p>
          </div>

          {/* Round type — unified hairline ledger instead of 4 identical SaaS cards */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-ink">Round type</p>
            <div
              role="radiogroup"
              aria-label="Interview round type"
              className="divide-y divide-rule border-y border-rule"
            >
              {INTERVIEW_MODE_OPTIONS.map((option) => {
                const selected = interviewMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setInterviewMode(option.value)}
                    className={cn(
                      "flex w-full cursor-pointer items-start gap-3.5 px-2 py-3.5 text-left transition-colors",
                      selected
                        ? "bg-surface/80"
                        : "hover:bg-surface/40",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                        selected
                          ? "border-signal bg-signal"
                          : "border-ink-muted/45 bg-transparent",
                      )}
                    >
                      {selected ? (
                        <span className="size-1.5 rounded-full bg-white" />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block text-sm tracking-[-0.01em]",
                          selected
                            ? "font-semibold text-ink"
                            : "font-medium text-ink/90",
                        )}
                      >
                        {option.label}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                        {option.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Duration & Interviewer bar — aligned recessed segmented controls */}
          <div className="grid gap-6 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-ink">Duration</p>
              <div
                role="radiogroup"
                aria-label="Interview duration"
                className="grid grid-cols-3 rounded-lg border border-rule bg-surface-subtle p-1"
              >
                {INTERVIEW_DURATION_OPTIONS.map((option) => {
                  const selected = targetDurationSec === option.seconds;
                  return (
                    <button
                      key={option.seconds}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setTargetDurationSec(option.seconds)}
                      className={cn(
                        "h-8 cursor-pointer rounded-md text-xs tabular-nums transition-colors",
                        selected
                          ? "bg-surface font-semibold text-ink shadow-xs ring-1 ring-rule"
                          : "font-medium text-ink-muted hover:text-ink",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-ink-muted">
                {
                  INTERVIEW_DURATION_OPTIONS.find(
                    (o) => o.seconds === targetDurationSec,
                  )?.hint
                }
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-ink">Interviewer bar</p>
              <div
                role="radiogroup"
                aria-label="Interviewer strictness"
                className="grid grid-cols-3 rounded-lg border border-rule bg-surface-subtle p-1"
              >
                {INTERVIEW_DIFFICULTY_OPTIONS.map((option) => {
                  const selected = interviewDifficulty === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setInterviewDifficulty(option.value)}
                      className={cn(
                        "h-8 cursor-pointer rounded-md text-xs transition-colors",
                        selected
                          ? "bg-surface font-semibold text-ink shadow-xs ring-1 ring-rule"
                          : "font-medium text-ink-muted hover:text-ink",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-ink-muted">
                {
                  INTERVIEW_DIFFICULTY_OPTIONS.find(
                    (o) => o.value === interviewDifficulty,
                  )?.description
                }
              </p>
            </div>
          </div>

          <AudioDeviceCheck
            compact
            onReadyChange={setMicReady}
            onDevicesChange={setSelectedDevices}
          />

          {/* Clean hairline summary ledger — natural language, zero middle-dots */}
          <dl className="grid gap-4 border-t border-rule pt-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-ink-muted">Resume</dt>
              <dd className="mt-0.5 truncate font-semibold text-ink">
                {selectedResume?.fileName}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Role</dt>
              <dd className="mt-0.5 truncate font-semibold text-ink">
                {jobSummary}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Session</dt>
              <dd className="mt-0.5 font-semibold text-ink">
                {Math.round(targetDurationSec / 60)}-minute{" "}
                {interviewMode === "behavioral"
                  ? "behavioral interview"
                  : formatInterviewMode(interviewMode).toLowerCase()}{" "}
                ({formatInterviewDifficulty(interviewDifficulty)})
              </dd>
            </div>
          </dl>

          {roomNotice ? (
            <p
              role="alert"
              className="rounded-lg border border-danger-ink/35 bg-surface px-4 py-3 text-xs leading-relaxed text-danger-ink"
            >
              {roomNotice}
            </p>
          ) : null}

          <div className="flex items-center justify-between border-t border-rule pt-5">
            <button
              type="button"
              disabled={isStartingSession}
              onClick={() => {
                setRoomNotice(null);
                setStep(2);
              }}
              className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-rule bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-ink-muted disabled:cursor-not-allowed disabled:opacity-60"
            >
              Back
            </button>
            <button
              type="button"
              disabled={isStartingSession}
              onClick={() => void handleJoinInterview()}
              className="button--brand inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isStartingSession ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Starting interview room…</span>
                </>
              ) : (
                <>
                  <Mic className="size-3.5" aria-hidden="true" />
                  <span>
                    {micReady ? "Join interview room" : "Join interview"}
                  </span>
                </>
              )}
            </button>
          </div>
        </section>
      ) : null}

      <ResumePreviewModal
        key={activePreview?.id ?? "closed"}
        resume={activePreview}
        onClose={() => setPreviewId(null)}
        onReparse={handleReparse}
        isReparsing={isReparsing}
      />

      <JobPreviewModal
        key={activeJobPreview?.id ?? "closed-job"}
        job={activeJobPreview}
        onClose={() => setPreviewJobId(null)}
        onReparse={handleReparseJob}
        isReparsing={isReparsingJob}
      />
    </div>
  );
}
