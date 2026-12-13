import { Suspense } from "react";
import { Mic, SlidersHorizontal, FileText } from "lucide-react";
import { PrepAloudAvatar } from "@/components/logo";
import { requireSession } from "@/lib/auth-session";

const UPCOMING_MODULES = [
  {
    icon: Mic,
    title: "Live voice rounds",
    description:
      "Practice system design, coding trade-offs, and behavioral follow-ups out loud.",
  },
  {
    icon: SlidersHorizontal,
    title: "Role & level calibration",
    description:
      "Tune the interviewer for backend, frontend, or staff-level depth.",
  },
  {
    icon: FileText,
    title: "Post-call scorecards",
    description:
      "Review transcripts with timestamped notes on clarity, pacing, and depth.",
  },
] as const;

async function WorkspaceContent() {
  const session = await requireSession();
  const firstName = session.user.name.split(" ")[0] || session.user.name;

  return (
    <div className="space-y-6">
      {/* Dark acoustic studio welcome banner */}
      <section className="relative overflow-hidden rounded-[22px] border border-stage-shell-border bg-stage-shell p-6 text-[#ECEBE6] shadow-[0_20px_50px_-24px_rgba(20,20,19,0.4)] sm:p-9">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-signal-bright">
              <span
                className="size-2 rounded-full bg-signal shadow-[0_0_0_4px_rgba(227,155,53,0.18)]"
                aria-hidden="true"
              />
              <span>Studio ready</span>
            </div>

            <h1 className="mt-3 text-2xl font-semibold tracking-[-0.03em] text-[#F5F4EF] sm:text-3xl">
              Welcome back, {firstName}.
            </h1>

            <p className="mt-2.5 text-sm leading-relaxed text-[#ECEBE6]/70">
              Your early-access workspace is active for{" "}
              <span className="font-mono text-[#F5F4EF]">
                {session.user.email}
              </span>
              . Interview rooms and voice sessions will appear here as they ship.
            </p>
          </div>

          <div className="shrink-0">
            <PrepAloudAvatar speaking={false} className="size-16 sm:size-20" />
          </div>
        </div>
      </section>

      {/* Upcoming studio capabilities */}
      <section aria-label="Workspace roadmap" className="grid gap-4 sm:grid-cols-3">
        {UPCOMING_MODULES.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-2xl border border-rule bg-surface p-5"
            >
              <div className="flex size-9 items-center justify-center rounded-lg border border-rule bg-canvas text-ink">
                <Icon className="size-4" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-sm font-semibold tracking-[-0.01em] text-ink">
                {item.title}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                {item.description}
              </p>
            </div>
          );
        })}
      </section>
    </div>
  );
}

export default function AppHomePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-44 w-full animate-pulse rounded-[22px] border border-rule bg-surface" />
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="h-36 animate-pulse rounded-2xl border border-rule bg-surface" />
            <div className="h-36 animate-pulse rounded-2xl border border-rule bg-surface" />
            <div className="h-36 animate-pulse rounded-2xl border border-rule bg-surface" />
          </div>
        </div>
      }
    >
      <WorkspaceContent />
    </Suspense>
  );
}
