import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { PrepAloudLogo } from "@/components/logo";
import { requireSession } from "@/lib/auth-session";

export const metadata: Metadata = {
  title: "Workspace",
  robots: {
    index: false,
    follow: false,
  },
};

function getInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "U"
  );
}

async function AuthenticatedAppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();

  return (
    <div className="flex min-h-svh flex-col bg-canvas">
      <header className="sticky top-0 z-20 border-b border-rule bg-surface/90 backdrop-blur-xs">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/app"
              className="inline-flex items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
            >
              <PrepAloudLogo markClassName="size-6" />
            </Link>
            <span
              aria-hidden="true"
              className="h-4 w-px bg-rule"
            />
            <span className="text-xs font-medium text-ink-muted">Studio</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2.5">
              {session.user.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={session.user.image}
                  alt={session.user.name}
                  referrerPolicy="no-referrer"
                  className="size-8 rounded-full border border-rule object-cover"
                />
              ) : (
                <span className="flex size-8 items-center justify-center rounded-full border border-rule bg-canvas text-xs font-semibold text-ink">
                  {getInitials(session.user.name)}
                </span>
              )}
              <div className="hidden text-left sm:block">
                <p className="text-xs font-medium leading-tight text-ink">
                  {session.user.name}
                </p>
                <p className="mt-0.5 text-[11px] leading-tight text-ink-muted">
                  {session.user.email}
                </p>
              </div>
            </div>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
    </div>
  );
}

function AppShellSkeleton() {
  return (
    <div className="flex min-h-svh flex-col bg-canvas">
      <div className="h-16 border-b border-rule bg-surface" />
      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
        <div className="h-44 w-full animate-pulse rounded-2xl border border-rule bg-surface" />
      </div>
    </div>
  );
}

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AuthenticatedAppShell>{children}</AuthenticatedAppShell>
    </Suspense>
  );
}
