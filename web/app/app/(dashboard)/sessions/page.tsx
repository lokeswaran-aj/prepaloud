import type { Metadata } from "next";
import { Mic } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/dashboard/page-header";

export const metadata: Metadata = {
  title: "Sessions",
};

export default function SessionsPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Sessions"
        description="Transcripts and feedback notes from your completed 10-minute screenings."
        action={
          <Link
            href="/app/new"
            className="button--brand inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold"
          >
            <Mic className="size-3.5" aria-hidden="true" />
            <span>Start interview</span>
          </Link>
        }
      />

      <div className="border-t border-rule py-10">
        <h2 className="text-sm font-semibold text-ink">
          No completed sessions yet
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
          Once you finish a screening call, the full conversation transcript and
          recruiter notes will appear in this log.
        </p>
      </div>
    </div>
  );
}
