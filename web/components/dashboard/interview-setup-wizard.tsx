"use client";

import { useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, Mic, Upload } from "lucide-react";
import Link from "next/link";
import { AudioDeviceCheck } from "@/components/dashboard/audio-device-check";
import { cn } from "@/lib/cn";

type StepNumber = 1 | 2 | 3;

const STEPS = [
  { num: 1, label: "1. Resume" },
  { num: 2, label: "2. Job description" },
  { num: 3, label: "3. Audio check" },
  { num: 4, label: "4. Interview" },
] as const;

export function InterviewSetupWizard() {
  const [step, setStep] = useState<StepNumber>(1);

  // Step 1 — Resume
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [resumeFileName, setResumeFileName] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 2 — Job description
  const [manualJdMode, setManualJdMode] = useState(false);
  const [jobUrl, setJobUrl] = useState("");
  const [manualRole, setManualRole] = useState("");
  const [manualJd, setManualJd] = useState("");

  // Step 3 — Audio check
  const [micReady, setMicReady] = useState(false);
  const [roomNotice, setRoomNotice] = useState<string | null>(null);

  function handleResumeSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setResumeFileName(file.name);
    setStepError(null);
  }

  function handleNextFromResume() {
    if (!resumeFileName) {
      setStepError("Choose a resume file to continue.");
      return;
    }
    setStepError(null);
    setStep(2);
  }

  function handleNextFromJob() {
    if (!manualJdMode && !jobUrl.trim()) {
      setStepError("Enter a job posting URL or paste the description instead.");
      return;
    }
    if (manualJdMode && !manualJd.trim()) {
      setStepError("Paste the job description text to continue.");
      return;
    }
    setStepError(null);
    setStep(3);
  }

  function handleJoinInterview() {
    setRoomNotice(
      "Your setup is ready. Live 10-minute voice calls are not connected yet.",
    );
  }

  const jobSummary = !manualJdMode
    ? jobUrl.trim() || "Job link"
    : manualRole.trim() || "Pasted job description";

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
          Step {step} of 4
        </span>
      </div>

      {/* 4-step sequence indicator */}
      <ol
        aria-label="Interview setup progress"
        className="grid grid-cols-4 gap-2"
      >
        {STEPS.map((item) => {
          const isDone = item.num < step;
          const isCurrent = item.num === step;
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
      {step === 1 ? (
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

          <div className="rounded-xl border border-dashed border-rule bg-surface p-6 sm:p-7">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={handleResumeSelect}
              className="sr-only"
              aria-label="Upload resume"
            />

            {resumeFileName ? (
              <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  <CheckCircle2
                    className="size-5 shrink-0 text-emerald-700 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {resumeFileName}
                    </p>
                    <p className="text-xs text-ink-muted">
                      Selected for this screening
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-rule bg-surface-subtle px-3 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
                >
                  Change file
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Upload a resume (PDF or DOCX)
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Up to 5 MB. Saved resumes from your library will appear here
                    once you upload them.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="button--brand inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold sm:w-auto"
                >
                  <Upload className="size-3.5" aria-hidden="true" />
                  <span>Choose file</span>
                </button>
              </div>
            )}
          </div>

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
              onClick={handleNextFromResume}
              className="button--brand inline-flex h-9 cursor-pointer items-center rounded-lg px-4 text-xs font-semibold"
            >
              Continue
            </button>
          </div>
        </section>
      ) : null}

      {/* STEP 2: JOB DESCRIPTION */}
      {step === 2 ? (
        <section className="space-y-5">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-ink">
              Add the job description
            </h1>
            <p className="mt-1 max-w-xl text-sm text-ink-muted">
              Paste a job link to import requirements automatically, or paste
              the description directly.
            </p>
          </div>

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
                    value={jobUrl}
                    onChange={(e) => {
                      setJobUrl(e.target.value);
                      setStepError(null);
                    }}
                    placeholder="https://jobs.lever.co/company/role-id"
                    className="h-10 w-full rounded-lg border border-rule bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink"
                  />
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

          {stepError ? (
            <p role="alert" className="text-xs font-medium text-danger-ink">
              {stepError}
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
              onClick={handleNextFromJob}
              className="button--brand inline-flex h-9 cursor-pointer items-center rounded-lg px-4 text-xs font-semibold"
            >
              Continue
            </button>
          </div>
        </section>
      ) : null}

      {/* STEP 3: AUDIO & MIC CHECK */}
      {step === 3 ? (
        <section className="space-y-5">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-ink">
              Check your mic and audio
            </h1>
            <p className="mt-1 max-w-xl text-sm text-ink-muted">
              Make sure your microphone picks up your voice and you can hear the
              test chime before joining the call.
            </p>
          </div>

          <AudioDeviceCheck compact onReadyChange={setMicReady} />

          {/* Clean hairline summary ledger */}
          <dl className="grid gap-3 border-t border-rule pt-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-ink-muted">Resume</dt>
              <dd className="mt-0.5 truncate font-semibold text-ink">
                {resumeFileName}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Job description</dt>
              <dd className="mt-0.5 truncate font-semibold text-ink">
                {jobSummary}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Format</dt>
              <dd className="mt-0.5 font-semibold text-ink">
                10-minute screening
              </dd>
            </div>
          </dl>

          {roomNotice ? (
            <p
              role="status"
              className="rounded-lg border border-signal/40 bg-surface px-4 py-3 text-xs leading-relaxed text-ink"
            >
              {roomNotice}
            </p>
          ) : null}

          <div className="flex items-center justify-between border-t border-rule pt-5">
            <button
              type="button"
              onClick={() => {
                setRoomNotice(null);
                setStep(2);
              }}
              className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-rule bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
            >
              Back
            </button>
            <button
              type="button"
              onClick={handleJoinInterview}
              className="button--brand inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-4 text-xs font-semibold"
            >
              <Mic className="size-3.5" aria-hidden="true" />
              <span>
                {micReady ? "Join screening room" : "Join interview"}
              </span>
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
