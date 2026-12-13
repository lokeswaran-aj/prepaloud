import { Suspense } from "react";
import type { Metadata } from "next";
import { InterviewSetupWizard } from "@/components/dashboard/interview-setup-wizard";
import { requireSession } from "@/lib/auth-session";
import { listUserJobs } from "@/lib/jobs";
import { listUserResumes } from "@/lib/resumes";

export const metadata: Metadata = {
  title: "Start Interview",
};

async function WizardContent() {
  const session = await requireSession();
  const [initialResumes, initialJobs] = await Promise.all([
    listUserResumes(session.user.id),
    listUserJobs(session.user.id),
  ]);
  return (
    <InterviewSetupWizard
      initialResumes={initialResumes}
      initialJobs={initialJobs}
    />
  );
}

export default function NewInterviewPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-5 w-32 animate-pulse rounded-md bg-rule/50" />
          <div className="h-36 animate-pulse rounded-xl border border-rule bg-surface" />
        </div>
      }
    >
      <WizardContent />
    </Suspense>
  );
}
