import type { Metadata } from "next";
import { JobsPanel } from "@/components/dashboard/jobs-panel";
import { PageHeader } from "@/components/dashboard/page-header";

export const metadata: Metadata = {
  title: "Jobs",
};

export default function JobsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        description="Paste a job posting URL to scrape requirements, or enter the description manually."
      />
      <JobsPanel />
    </div>
  );
}
