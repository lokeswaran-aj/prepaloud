"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronsUpDown,
  Loader2,
  LogOut,
  Settings,
} from "lucide-react";
import Link from "next/link";
import { ThemeMenuItem } from "@/components/dashboard/theme-toggle";
import { cn } from "@/lib/cn";

export interface SidebarUser {
  name: string;
  email: string;
  image?: string | null;
}

interface SidebarUserMenuProps {
  user: SidebarUser;
  settingsActive: boolean;
  isSigningOut: boolean;
  onSignOut: () => void;
  onNavigate?: () => void;
  placement?: "right" | "top";
}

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

function UserAvatar({ user }: { user: SidebarUser }) {
  if (user.image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.image}
        alt={user.name}
        referrerPolicy="no-referrer"
        className="size-8 shrink-0 rounded-lg border border-rule object-cover"
      />
    );
  }

  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink text-xs font-semibold text-canvas">
      {getInitials(user.name)}
    </span>
  );
}

export function SidebarUserMenu({
  user,
  settingsActive,
  isSigningOut,
  onSignOut,
  onNavigate,
  placement = "right",
}: SidebarUserMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
          open ? "bg-surface shadow-xs" : "hover:bg-surface/75",
        )}
      >
        <UserAvatar user={user} />

        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight text-ink">
            {user.name}
          </p>
          <p className="mt-0.5 truncate text-[11.5px] leading-tight text-ink-muted">
            {user.email}
          </p>
        </div>

        <ChevronsUpDown
          className="size-4 shrink-0 text-ink-muted"
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Account menu"
          className={cn(
            "absolute z-50 rounded-xl border border-rule bg-surface text-ink shadow-[0_16px_40px_-14px_rgba(20,20,19,0.28)] dark:shadow-[0_18px_44px_-12px_rgba(0,0,0,0.65)]",
            placement === "right"
              ? "bottom-0 left-[calc(100%+10px)] w-60"
              : "right-0 bottom-[calc(100%+8px)] left-0",
          )}
        >
          {/* User identity header */}
          <div className="flex items-center gap-2.5 border-b border-rule px-3 py-2.5">
            <UserAvatar user={user} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold leading-tight text-ink">
                {user.name}
              </p>
              <p className="mt-0.5 truncate text-[11.5px] leading-tight text-ink-muted">
                {user.email}
              </p>
            </div>
          </div>

          {/* Preferences & Settings */}
          <div className="border-b border-rule p-1">
            <Link
              href="/app/settings"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                settingsActive
                  ? "bg-canvas font-semibold text-ink"
                  : "text-ink hover:bg-canvas",
              )}
            >
              <Settings
                className="size-4 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
              <span>Settings</span>
            </Link>

            <ThemeMenuItem />
          </div>

          {/* Log out */}
          <div className="p-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
              disabled={isSigningOut}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSigningOut ? (
                <Loader2
                  className="size-4 shrink-0 animate-spin text-ink-muted"
                  aria-hidden="true"
                />
              ) : (
                <LogOut
                  className="size-4 shrink-0 text-ink-muted"
                  aria-hidden="true"
                />
              )}
              <span>{isSigningOut ? "Logging out…" : "Log out"}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
