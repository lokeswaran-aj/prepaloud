"use client";

import Link from "next/link";
import type { JobListItem } from "@/lib/job-schema";
import type { ResumeListItem } from "@/lib/resume-schema";
import { useLiveJobs, useLiveResumes } from "@/lib/use-dashboard-resources";

export function OverviewJobSummary({
  initialJobs,
}: {
  initialJobs: JobListItem[];
}) {
  const { data: jobs } = useLiveJobs(initialJobs);
  const count = jobs.length;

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

export function OverviewResumeSummary({
  initialResumes,
}: {
  initialResumes: ResumeListItem[];
}) {
  const { data: resumes } = useLiveResumes(initialResumes);
  const count = resumes.length;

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
