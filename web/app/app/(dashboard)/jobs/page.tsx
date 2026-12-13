import { Suspense } from "react";
import type { Metadata } from "next";
import { JobsPanel } from "@/components/dashboard/jobs-panel";
import { PageHeader } from "@/components/dashboard/page-header";
import { requireSession } from "@/lib/auth-session";
import { listUserJobs } from "@/lib/jobs";

export const metadata: Metadata = {
  title: "Jobs",
};

async function JobsContent() {
  const session = await requireSession();
  const initialJobs = await listUserJobs(session.user.id);
  return <JobsPanel initialJobs={initialJobs} />;
}

export default function JobsPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Jobs"
        description="Import a job posting link or paste the description so the interviewer tailors questions to the role."
      />
      <Suspense
        fallback={
          <div className="space-y-6">
            <div className="h-36 animate-pulse rounded-xl border border-rule bg-surface" />
            <div className="h-28 animate-pulse rounded-xl bg-rule/30" />
          </div>
        }
      >
        <JobsContent />
      </Suspense>
    </div>
  );
}
