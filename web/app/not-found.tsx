import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { PrepAloudLogo } from "@/components/logo";

export const metadata: Metadata = {
  title: "Page Not Found — PrepAloud",
};

export default function NotFound() {
  return (
    <main className="hero-canvas-bg relative flex min-h-dvh w-full flex-col justify-between overflow-hidden px-5 py-6 sm:px-8 sm:py-8">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-center">
        <Link
          href="/"
          className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-rose"
        >
          <PrepAloudLogo markClassName="size-7" />
        </Link>
      </header>

      <section className="mx-auto flex w-full max-w-xl flex-col items-center text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-rule bg-surface/90 px-3.5 py-1.5 font-mono text-xs font-medium text-ink-muted shadow-xs">
          <span
            className="size-1.5 rounded-full bg-brand-rose"
            aria-hidden="true"
          />
          <span>404 · Page not found</span>
        </div>

        <h1 className="mt-5 text-[clamp(2rem,4.8vw,3.35rem)] font-bold leading-[1.08] tracking-[-0.04em] text-ink">
          This room doesn&apos;t exist.
        </h1>

        <p className="mt-3.5 max-w-md text-[15px] leading-relaxed text-ink-muted sm:text-[16.5px]">
          The page you&apos;re looking for may have moved or never existed. Head
          back to PrepAloud to join the early access waitlist.
        </p>

        <Link
          href="/"
          className="mt-7 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#FF6B3D] via-[#F43F5E] to-[#E11D48] px-6 text-sm font-semibold text-white shadow-[0_8px_22px_-6px_rgba(244,63,94,0.62)] transition-all hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-rose"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Back to PrepAloud</span>
        </Link>
      </section>

      <div aria-hidden="true" className="h-7" />
    </main>
  );
}
