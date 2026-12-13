"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/cn";

const emptySubscribe = () => () => {};

function useHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

/**
 * Compact menu-row Dark Mode switch for the sidebar account pop-up menu.
 * Matches the height, icon alignment, and hover state of sibling menu items.
 */
export function ThemeMenuItem() {
  const { resolvedTheme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const isDark = hydrated && resolvedTheme === "dark";

  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={isDark}
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <span className="flex items-center gap-2.5">
        {isDark ? (
          <Moon className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
        ) : (
          <Sun className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
        )}
        <span>Dark mode</span>
      </span>

      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
          isDark
            ? "border-ink bg-ink"
            : "border-rule bg-canvas",
        )}
      >
        <span
          className={cn(
            "size-3.5 rounded-full transition-transform",
            isDark
              ? "translate-x-[18px] bg-canvas"
              : "translate-x-[2px] bg-ink-muted",
          )}
        />
      </span>
    </button>
  );
}

/**
 * Tactile visual theme swatch picker for the Settings page.
 */
export function ThemeSwatchPicker({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const activeTheme = hydrated ? (resolvedTheme ?? "light") : "light";

  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className={cn("grid max-w-sm grid-cols-2 gap-3", className)}
    >
      <button
        type="button"
        role="radio"
        aria-checked={activeTheme === "light"}
        onClick={() => setTheme("light")}
        className={cn(
          "group cursor-pointer rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
          activeTheme === "light"
            ? "border-ink bg-surface ring-1 ring-ink"
            : "border-rule bg-surface hover:border-ink-muted",
        )}
      >
        <div
          aria-hidden="true"
          className="flex h-14 overflow-hidden rounded-lg border border-[#DEDCD5] bg-[#F3F2EE]"
        >
          <div className="w-8 border-r border-[#DEDCD5] bg-[#EAE9E3] p-1.5">
            <div className="h-1.5 w-4 rounded-xs bg-[#161615]" />
            <div className="mt-1.5 h-1 w-5 rounded-xs bg-[#B9B7AF]" />
          </div>
          <div className="flex-1 p-2">
            <div className="h-4 w-full rounded-xs bg-[#171716]" />
            <div className="mt-1.5 h-1.5 w-10 rounded-xs bg-[#C8C6BE]" />
          </div>
        </div>
        <span className="mt-2 flex items-center justify-between text-xs font-medium text-ink">
          <span>Light</span>
          <Sun className="size-3.5 text-ink-muted" aria-hidden="true" />
        </span>
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={activeTheme === "dark"}
        onClick={() => setTheme("dark")}
        className={cn(
          "group cursor-pointer rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
          activeTheme === "dark"
            ? "border-ink bg-surface ring-1 ring-ink"
            : "border-rule bg-surface hover:border-ink-muted",
        )}
      >
        <div
          aria-hidden="true"
          className="flex h-14 overflow-hidden rounded-lg border border-[#2E2E2B] bg-[#151514]"
        >
          <div className="w-8 border-r border-[#2E2E2B] bg-[#1B1B19] p-1.5">
            <div className="h-1.5 w-4 rounded-xs bg-[#F5F4EF]" />
            <div className="mt-1.5 h-1 w-5 rounded-xs bg-[#52514C]" />
          </div>
          <div className="flex-1 p-2">
            <div className="h-4 w-full rounded-xs bg-[#242421]" />
            <div className="mt-1.5 h-1.5 w-10 rounded-xs bg-[#484742]" />
          </div>
        </div>
        <span className="mt-2 flex items-center justify-between text-xs font-medium text-ink">
          <span>Dark</span>
          <Moon className="size-3.5 text-ink-muted" aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}
