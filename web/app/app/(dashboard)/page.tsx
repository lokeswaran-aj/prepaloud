import { Suspense } from "react";
import type { Metadata } from "next";
import { Mic } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/dashboard/page-header";
import { PrepAloudAvatar } from "@/components/logo";
import { requireSession } from "@/lib/auth-session";
import { getUserJobCount } from "@/lib/jobs";
import { getUserResumeCount } from "@/lib/resumes";

export const metadata: Metadata = {
  title: "Overview",
};

const CALL_STEPS = [
  "Pick a resume",
  "Add a job link or description",
  "Test your microphone",
  "Speak for 10 minutes",
] as const;

async function JobCountSummary() {
  const session = await requireSession();
  const count = await getUserJobCount(session.user.id);

  return (
    <div className="flex items-baseline justify-between gap-4">
      <div>
        <h2 className="text-sm font-semibold text-ink">Job postings</h2>
        <p className="mt-1 text-xs text-ink-muted">
          {count === 0
            ? "No job descriptions saved yet."
            : `${count} ${count === 1 ? "job" : "jobs"} saved.`}
        </p>
      </div>
      <Link
        href="/app/jobs"
        className="shrink-0 text-xs font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
      >
        {count === 0 ? "Add a job" : "Manage"}
      </Link>
    </div>
  );
}

async function ResumeCountSummary() {
  const session = await requireSession();
  const count = await getUserResumeCount(session.user.id);

  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-6 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
      <div>
        <h2 className="text-sm font-semibold text-ink">Resumes</h2>
        <p className="mt-1 text-xs text-ink-muted">
          {count === 0
            ? "No resumes uploaded yet."
            : `${count} ${count === 1 ? "resume" : "resumes"} uploaded.`}
        </p>
      </div>
      <Link
        href="/app/resumes"
        className="shrink-0 text-xs font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
      >
        {count === 0 ? "Upload resume" : "Manage"}
      </Link>
    </div>
  );
}

export default function OverviewPage() {
  return (
    <div className="space-y-10">
      <PageHeader title="Overview" />

      {/* The single bold studio centerpiece — consistent whether library is empty or populated */}
      <section
        aria-label="Start a screening interview"
        className="relative overflow-hidden rounded-2xl border border-stage-shell-border bg-stage-shell p-7 text-[#F4F3EE] sm:p-8"
      >
        <div className="flex flex-col gap-7 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-lg">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-signal-bright">
              <span
                className="size-2 rounded-full bg-signal shadow-[0_0_0_4px_rgba(227,155,53,0.18)]"
                aria-hidden="true"
              />
              <span>Ten-minute voice screening</span>
            </div>

            <h2 className="mt-3 text-2xl font-semibold leading-tight tracking-[-0.03em] text-[#F5F4EF] sm:text-[28px]">
              Practice the recruiter screen out loud.
            </h2>

            <p className="mt-2.5 text-sm leading-relaxed text-[#ECEBE6]/72">
              An AI recruiter reads your resume against the role and pushes back
              on your answers in real time.
            </p>

            <div className="mt-6">
              <Link
                href="/app/new"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F4F3EE] px-4 text-sm font-semibold text-[#161615] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4F3EE]"
              >
                <Mic className="size-4 shrink-0" aria-hidden="true" />
                <span>Start interview</span>
              </Link>
            </div>
          </div>

          <div className="hidden shrink-0 pr-2 sm:block">
            <PrepAloudAvatar speaking={false} className="size-22" />
          </div>
        </div>

        {/* Quiet inline sequence ledger */}
        <ol className="mt-7 grid grid-cols-2 gap-x-6 gap-y-2 border-t border-white/10 pt-5 text-xs text-[#ECEBE6]/65 sm:grid-cols-4">
          {CALL_STEPS.map((label, index) => (
            <li key={label} className="flex items-baseline gap-2">
              <span className="font-mono text-[11px] text-signal-bright">
                {index + 1}.
              </span>
              <span>{label}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* Quiet hairline session log directly on the canvas — no nested SaaS cards */}
      <section aria-labelledby="recent-sessions-heading">
        <div className="flex items-baseline justify-between border-b border-rule pb-3">
          <h2
            id="recent-sessions-heading"
            className="text-sm font-semibold tracking-[-0.01em] text-ink"
          >
            Recent sessions
          </h2>
          <Link
            href="/app/sessions"
            className="text-xs font-medium text-ink-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
          >
            All sessions
          </Link>
        </div>

        <div className="py-8">
          <p className="text-sm font-medium text-ink">No recordings yet</p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            After your first 10-minute screening, your transcript and breakdown
            notes will be listed here.
          </p>
        </div>
      </section>

      {/* Quiet hairline preparation index */}
      <section
        aria-label="Preparation library"
        className="border-t border-rule pt-6"
      >
        <div className="grid gap-8 sm:grid-cols-2">
          <Suspense
            fallback={
              <div>
                <div className="h-4 w-24 animate-pulse rounded-sm bg-rule/50" />
                <div className="mt-2 h-3.5 w-40 animate-pulse rounded-sm bg-rule/35" />
              </div>
            }
          >
            <JobCountSummary />
          </Suspense>

          <Suspense
            fallback={
              <div className="border-t border-rule pt-6 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
                <div className="h-4 w-20 animate-pulse rounded-sm bg-rule/50" />
                <div className="mt-2 h-3.5 w-36 animate-pulse rounded-sm bg-rule/35" />
              </div>
            }
          >
            <ResumeCountSummary />
          </Suspense>
        </div>
      </section>
    </div>
  );
}
