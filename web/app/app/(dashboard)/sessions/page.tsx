import { Suspense } from "react";
import type { Metadata } from "next";
import { Mic } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/dashboard/page-header";
import { SessionsPanel } from "@/components/sessions/sessions-panel";
import { requireSession } from "@/lib/auth-session";
import { listUserSessions } from "@/lib/sessions";

export const metadata: Metadata = {
  title: "Sessions",
};

async function SessionsListContent() {
  const session = await requireSession();
  const initialSessions = await listUserSessions(session.user.id);
  return <SessionsPanel initialSessions={initialSessions} />;
}

export default function SessionsPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Sessions"
        description="Transcripts and feedback notes from your 10-minute screenings."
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

      <Suspense
        fallback={
          <div className="space-y-3 border-t border-rule pt-4">
            <div className="h-14 animate-pulse rounded-lg bg-rule/45" />
            <div className="h-14 animate-pulse rounded-lg bg-rule/35" />
          </div>
        }
      >
        <SessionsListContent />
      </Suspense>
    </div>
  );
}
