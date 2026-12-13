"use client";

import { useEffect, useState } from "react";
import {
  Briefcase,
  Clock,
  FileText,
  LayoutGrid,
  Menu,
  Mic,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  SidebarUserMenu,
  type SidebarUser,
} from "@/components/dashboard/sidebar-user-menu";
import { PrepAloudLogo } from "@/components/logo";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { clearAllLiveResources } from "@/lib/live-resource";

export type DashboardUser = SidebarUser;

interface DashboardShellProps {
  user: DashboardUser;
  children: React.ReactNode;
}

const PRIMARY_NAV = [
  { href: "/app", label: "Overview", icon: LayoutGrid, exact: true },
  { href: "/app/sessions", label: "Sessions", icon: Clock, exact: false },
  { href: "/app/jobs", label: "Jobs", icon: Briefcase, exact: false },
  { href: "/app/resumes", label: "Resumes", icon: FileText, exact: false },
] as const;

function isRouteActive(pathname: string, href: string, exact: boolean): boolean {
  if (exact) {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

interface SidebarContentProps {
  user: DashboardUser;
  pathname: string;
  isSigningOut: boolean;
  onSignOut: () => void;
  onNavigate?: () => void;
  menuPlacement: "right" | "top";
}

function SidebarContent({
  user,
  pathname,
  isSigningOut,
  onSignOut,
  onNavigate,
  menuPlacement,
}: SidebarContentProps) {
  const settingsActive = isRouteActive(pathname, "/app/settings", false);

  return (
    <div className="flex h-full flex-col gap-5 px-3 py-4">
      {/* Brand mark */}
      <div className="px-2 pt-0.5">
        <Link
          href="/app"
          onClick={onNavigate}
          className="inline-flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          <PrepAloudLogo markClassName="size-[22px]" />
        </Link>
      </div>

      {/* Primary CTA */}
      <Link
        href="/app/new"
        onClick={onNavigate}
        className="button--brand inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg px-3 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <Mic className="size-3.5 shrink-0" aria-hidden="true" />
        <span>Start interview</span>
      </Link>

      {/* Primary navigation */}
      <nav aria-label="Workspace navigation" className="flex flex-col gap-0.5">
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(pathname, item.href, item.exact);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                active
                  ? "bg-surface font-semibold text-ink"
                  : "font-medium text-ink-muted hover:bg-surface/55 hover:text-ink",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex-1" />

      {/* Bottom-left user card with pop-up menu */}
      <SidebarUserMenu
        user={user}
        settingsActive={settingsActive}
        isSigningOut={isSigningOut}
        onSignOut={onSignOut}
        onNavigate={onNavigate}
        placement={menuPlacement}
      />
    </div>
  );
}

export function DashboardShell({ user, children }: DashboardShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await authClient.signOut();
      clearAllLiveResources();
      // Full navigation clears Next.js `<Activity>` preserved route trees across sessions
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/sign-in");
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <div className="flex min-h-svh w-full bg-canvas text-ink">
      {/* Desktop persistent sidebar */}
      <aside className="sticky top-0 z-30 hidden h-svh w-58 shrink-0 border-r border-rule bg-sidebar lg:block">
        <SidebarContent
          user={user}
          pathname={pathname}
          isSigningOut={isSigningOut}
          onSignOut={handleSignOut}
          menuPlacement="right"
        />
      </aside>

      {/* Mobile slide-over sidebar drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-64 border-r border-rule bg-sidebar shadow-2xl">
            <div className="flex justify-end px-3 pt-3">
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-8 items-center justify-center rounded-lg border border-rule bg-surface text-ink"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="h-[calc(100svh-44px)]">
              <SidebarContent
                user={user}
                pathname={pathname}
                isSigningOut={isSigningOut}
                onSignOut={handleSignOut}
                onNavigate={() => setMobileOpen(false)}
                menuPlacement="top"
              />
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main workspace column */}
      <div className="flex min-h-svh min-w-0 flex-1 flex-col">
        {/* Mobile top header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-rule bg-sidebar/95 px-4 backdrop-blur-xs lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="inline-flex size-9 items-center justify-center rounded-lg border border-rule bg-surface text-ink"
            >
              <Menu className="size-4" aria-hidden="true" />
            </button>
            <Link href="/app" className="inline-flex items-center">
              <PrepAloudLogo markClassName="size-5" />
            </Link>
          </div>

          <Link
            href="/app/new"
            className="button--brand inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
          >
            <Mic className="size-3.5" aria-hidden="true" />
            <span>Start</span>
          </Link>
        </header>

        <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-8 sm:px-10 sm:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
