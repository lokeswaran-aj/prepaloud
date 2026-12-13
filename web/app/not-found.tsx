import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { PrepAloudLogo } from "@/components/logo";

export const metadata: Metadata = {
  title: "Page Not Found",
};

export default function NotFound() {
  return (
    <div className="hero-canvas-bg relative flex min-h-svh w-full flex-col justify-between overflow-x-clip px-5 py-6 sm:px-8 sm:py-8">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-center">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-full px-3 touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          <PrepAloudLogo markClassName="size-7" />
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-col items-center py-12 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-rule bg-surface/90 px-3.5 py-1.5 font-mono text-xs font-medium text-ink-muted shadow-xs">
          <span
            className="size-1.5 rounded-full bg-signal"
            aria-hidden="true"
          />
          <span>404 · Page not found</span>
        </div>

        <h1 className="mt-5 text-balance text-[clamp(2rem,4.8vw,3.35rem)] font-semibold leading-[1.08] tracking-[-0.03em] text-ink">
          This room doesn&apos;t exist.
        </h1>

        <p className="mt-3.5 max-w-md text-pretty text-[15px] leading-relaxed text-ink-muted sm:text-base">
          The page you&apos;re looking for may have moved or never existed. Head
          back to PrepAloud to join the early access waitlist.
        </p>

        <Link
          href="/"
          className="button--brand mt-7 inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold touch-manipulation select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Back to PrepAloud</span>
        </Link>
      </main>

      <div aria-hidden="true" className="h-7" />
    </div>
  );
}
