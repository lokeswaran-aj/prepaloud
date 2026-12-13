import { Suspense } from "react";
import type { Metadata } from "next";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { AudioDeviceCheck } from "@/components/dashboard/audio-device-check";
import { PageHeader } from "@/components/dashboard/page-header";
import { ThemeSwatchPicker } from "@/components/dashboard/theme-toggle";
import { requireSession } from "@/lib/auth-session";

export const metadata: Metadata = {
  title: "Settings",
};

async function AccountDetails() {
  const session = await requireSession();

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{session.user.name}</p>
        <p className="mt-0.5 truncate text-xs text-ink-muted">
          {session.user.email}
        </p>
      </div>
      <SignOutButton />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Settings"
        description="Microphone, speakers, theme, and Google account."
      />

      {/* Editorial hairline sections instead of identical stacked cards */}
      <div className="divide-y divide-rule border-t border-rule">
        <section
          aria-labelledby="settings-audio-heading"
          className="grid gap-5 py-7 lg:grid-cols-[220px_minmax(0,1fr)]"
        >
          <div>
            <h2
              id="settings-audio-heading"
              className="text-sm font-semibold text-ink"
            >
              Audio devices
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Choose your microphone and speaker output, then run a quick level
              check.
            </p>
          </div>
          <AudioDeviceCheck compact />
        </section>

        <section
          aria-labelledby="settings-appearance-heading"
          className="grid gap-5 py-7 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-center"
        >
          <div>
            <h2
              id="settings-appearance-heading"
              className="text-sm font-semibold text-ink"
            >
              Appearance
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Switch between light chalk and dark obsidian surfaces.
            </p>
          </div>
          <div>
            <ThemeSwatchPicker />
          </div>
        </section>

        <section
          aria-labelledby="settings-account-heading"
          className="grid gap-5 py-7 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-center"
        >
          <div>
            <h2
              id="settings-account-heading"
              className="text-sm font-semibold text-ink"
            >
              Account
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Authenticated with Google.
            </p>
          </div>
          <Suspense
            fallback={
              <div className="h-10 w-64 animate-pulse rounded-lg bg-rule/50" />
            }
          >
            <AccountDetails />
          </Suspense>
        </section>
      </div>
    </div>
  );
}
