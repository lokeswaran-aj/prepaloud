import type { Metadata } from "next";
import { CallPreview } from "@/components/landing/call-preview";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import { PrepAloudLogo } from "@/components/logo";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  return (
    <div className="hero-canvas-bg relative flex min-h-svh w-full flex-col overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-full focus:bg-surface focus:px-4 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-md focus:outline-2 focus:outline-offset-2 focus:outline-ink"
      >
        Skip to main content
      </a>

      {/* Clean centered brand header */}
      <header className="hero-enter-chrome mx-auto flex w-full max-w-[920px] shrink-0 items-center justify-center px-4 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-6 sm:pt-[max(1.75rem,env(safe-area-inset-top))]">
        <PrepAloudLogo markClassName="size-[26px]" />
      </header>

      {/* Single-screen centered Editorial Hero + Bauhaus Studio Live Call Glimpse */}
      <main
        id="main-content"
        className="my-auto flex w-full flex-col items-center py-6 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:py-8"
      >
        <section className="mx-auto flex w-full max-w-[680px] flex-col items-center px-4 pb-6 text-center sm:px-6 sm:pb-8">
          <h1 className="hero-enter-lead text-balance text-[clamp(2.2rem,4.7vw,3.55rem)] font-semibold leading-[1.06] tracking-[-0.032em] text-ink">
            Practice interviews like the{" "}
            <span className="font-serif text-[1.12em] font-normal italic tracking-[-0.012em]">
              real call.
            </span>
          </h1>

          <p className="hero-enter-sub mt-3 max-w-[490px] text-pretty text-[15px] leading-relaxed text-ink-muted sm:mt-3.5 sm:text-[16px]">
            Live AI voice interviews that push back on your answers, then break
            down where to sharpen them.
          </p>

          <div className="hero-enter-cta mt-5 flex w-full justify-center sm:mt-6">
            <WaitlistForm />
          </div>
        </section>

        <CallPreview />
      </main>
    </div>
  );
}
