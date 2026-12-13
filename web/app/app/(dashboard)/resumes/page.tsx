import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { ResumesPanel } from "@/components/dashboard/resumes-panel";

export const metadata: Metadata = {
  title: "Resumes",
};

export default function ResumesPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Resumes"
        description="Upload PDF or DOCX resumes so the AI interviewer asks grounded follow-ups on your background."
      />
      <ResumesPanel />
    </div>
  );
}
