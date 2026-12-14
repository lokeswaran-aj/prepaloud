import { Suspense } from "react";
import type { Metadata } from "next";
import { Mic } from "lucide-react";
import Link from "next/link";
import {
  OverviewJobSummary,
  OverviewResumeSummary,
} from "@/components/dashboard/overview-library-counts";
import { PageHeader } from "@/components/dashboard/page-header";
import { PrepAloudAvatar } from "@/components/logo";
import { OverviewRecentSessions } from "@/components/sessions/overview-recent-sessions";
import { requireSession } from "@/lib/auth-session";
import { listUserJobs } from "@/lib/jobs";
import { listUserResumes } from "@/lib/resumes";
import { listUserSessions } from "@/lib/sessions";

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
  const initialJobs = await listUserJobs(session.user.id);
  return <OverviewJobSummary initialJobs={initialJobs} />;
}

async function ResumeCountSummary() {
  const session = await requireSession();
  const initialResumes = await listUserResumes(session.user.id);
  return <OverviewResumeSummary initialResumes={initialResumes} />;
}

async function RecentSessionsSummary() {
  const session = await requireSession();
  const initialSessions = await listUserSessions(session.user.id);
  return <OverviewRecentSessions initialSessions={initialSessions} />;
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
                className="size-2 rounded-full bg-signal shadow-[0_0_0_4px_rgba(46,107,246,0.22)]"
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

        <Suspense
          fallback={
            <div className="space-y-3 py-5">
              <div className="h-10 animate-pulse rounded-lg bg-rule/40" />
              <div className="h-10 animate-pulse rounded-lg bg-rule/30" />
            </div>
          }
        >
          <RecentSessionsSummary />
        </Suspense>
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
