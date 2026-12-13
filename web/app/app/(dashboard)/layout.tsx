import { Suspense } from "react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { requireSession } from "@/lib/auth-session";

async function AuthenticatedDashboardShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();

  return (
    <DashboardShell
      user={{
        name: session.user.name,
        email: session.user.email,
        image: session.user.image,
      }}
    >
      {children}
    </DashboardShell>
  );
}

function DashboardShellSkeleton() {
  return (
    <div className="flex min-h-svh w-full bg-canvas">
      <div className="hidden w-60 shrink-0 border-r border-rule bg-sidebar p-4 lg:block">
        <div className="h-7 w-32 animate-pulse rounded-lg bg-rule/60" />
        <div className="mt-5 h-10 w-full animate-pulse rounded-xl bg-rule/55" />
        <div className="mt-5 space-y-2">
          <div className="h-9 w-full animate-pulse rounded-lg bg-rule/45" />
          <div className="h-9 w-full animate-pulse rounded-lg bg-rule/35" />
          <div className="h-9 w-full animate-pulse rounded-lg bg-rule/35" />
          <div className="h-9 w-full animate-pulse rounded-lg bg-rule/35" />
        </div>
      </div>
      <div className="mx-auto w-full max-w-4xl flex-1 px-5 py-8 sm:px-8">
        <div className="h-7 w-40 animate-pulse rounded-lg bg-rule/55" />
        <div className="mt-6 h-48 w-full animate-pulse rounded-2xl border border-rule bg-surface" />
      </div>
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<DashboardShellSkeleton />}>
      <AuthenticatedDashboardShell>{children}</AuthenticatedDashboardShell>
    </Suspense>
  );
}
