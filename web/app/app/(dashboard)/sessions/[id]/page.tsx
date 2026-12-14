import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { SessionDetailView } from "@/components/sessions/session-detail-view";
import { requireSession } from "@/lib/auth-session";
import { getUserSession } from "@/lib/sessions";

export const metadata: Metadata = {
  title: "Session Transcript",
};

const uuidParamSchema = z.uuid();

async function SessionDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!uuidParamSchema.safeParse(id).success) {
    notFound();
  }

  const authSession = await requireSession();
  const session = await getUserSession(authSession.user.id, id);

  if (!session) {
    notFound();
  }

  return <SessionDetailView initialSession={session} />;
}

export default function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-5 w-24 animate-pulse rounded-md bg-rule/50" />
          <div className="h-24 animate-pulse rounded-xl border border-rule bg-surface" />
          <div className="h-48 animate-pulse rounded-xl border border-rule bg-surface" />
        </div>
      }
    >
      <SessionDetailContent params={params} />
    </Suspense>
  );
}
