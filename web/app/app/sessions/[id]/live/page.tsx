import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { LiveInterviewRoom } from "@/components/sessions/live-interview-room";
import { requireSession } from "@/lib/auth-session";
import { getUserSession } from "@/lib/sessions";

export const metadata: Metadata = {
  title: "Live Screening Room",
};

const uuidParamSchema = z.uuid();

async function LiveRoomContent({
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

  if (session.status === "completed" || session.status === "failed") {
    redirect(`/app/sessions/${session.id}`);
  }

  return <LiveInterviewRoom session={session} />;
}

export default function LiveSessionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-svh items-center justify-center bg-canvas text-xs text-ink-muted">
          Loading screening room…
        </div>
      }
    >
      <LiveRoomContent params={params} />
    </Suspense>
  );
}
