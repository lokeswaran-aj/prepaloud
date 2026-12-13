import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { ResumesPanel } from "@/components/dashboard/resumes-panel";
import { requireSession } from "@/lib/auth-session";
import { listUserResumes } from "@/lib/resumes";

export const metadata: Metadata = {
  title: "Resumes",
};

async function ResumesContent() {
  const session = await requireSession();
  const initialResumes = await listUserResumes(session.user.id);
  return <ResumesPanel initialResumes={initialResumes} />;
}

export default function ResumesPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Resumes"
        description="Upload PDF or DOCX resumes so the AI interviewer asks grounded follow-ups on your background."
      />
      <Suspense
        fallback={
          <div className="space-y-6">
            <div className="h-24 animate-pulse rounded-xl border border-rule bg-surface" />
            <div className="h-28 animate-pulse rounded-xl bg-rule/30" />
          </div>
        }
      >
        <ResumesContent />
      </Suspense>
    </div>
  );
}
