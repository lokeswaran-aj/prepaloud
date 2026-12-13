import { Mic } from "lucide-react";
import { PrepAloudAvatar } from "@/components/logo";

const STUDIO_SIGNALS = [
  { label: "Trade-off depth", detail: "Probes every scaling claim" },
  { label: "Pacing & clarity", detail: "Flags rambling answers" },
  { label: "Scorecard", detail: "Timestamped notes after call" },
] as const;

/**
 * Right-hand dark Bauhaus acoustic chamber for the desktop split-screen login.
 * Mirrors PrepAloud's signature live voice call aesthetic with grounded lighting
 * and architectural hairline dividers instead of generic SaaS cards.
 */
export function LoginStudioPanel() {
  return (
    <aside
      aria-label="PrepAloud voice interview studio preview"
      className="relative hidden h-full min-h-[620px] flex-col justify-between overflow-hidden rounded-[24px] border border-stage-shell-border bg-stage-shell p-8 text-[#ECEBE6] shadow-[0_28px_70px_-28px_rgba(20,20,19,0.45)] lg:flex xl:p-11"
    >
      {/* Grounded warm amber radial light emanating from behind the AI voice medallion */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-[20%] left-[-6%] size-[460px] rounded-full opacity-75"
        style={{
          background:
            "radial-gradient(circle, rgba(227,155,53,0.15) 0%, rgba(227,155,53,0.04) 44%, transparent 72%)",
        }}
      />

      {/* Hairline acoustic studio grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)",
          backgroundSize: "52px 52px",
        }}
      />

      {/* Top channel telemetry bar */}
      <div className="relative z-10 flex items-center justify-between border-b border-white/[0.08] pb-5">
        <div className="flex items-center gap-2.5">
          <span
            className="size-2 rounded-full bg-signal shadow-[0_0_0_4px_rgba(227,155,53,0.18)]"
            aria-hidden="true"
          />
          <span className="text-xs font-medium tracking-[-0.01em] text-[#F2F1EC]">
            System Design Round
          </span>
          <span className="text-xs text-[#ECEBE6]/40">Staff Backend</span>
        </div>
        <span className="font-mono text-xs tabular-nums text-[#ECEBE6]/55">
          04:12
        </span>
      </div>

      {/* Center focal moment: AI voice medallion + live spoken exchange */}
      <div className="relative z-10 my-auto py-8">
        <div className="flex items-center gap-4">
          <PrepAloudAvatar speaking className="size-[62px] shrink-0" />
          <div>
            <p className="text-sm font-medium tracking-[-0.01em] text-[#F5F4EF]">
              PrepAloud AI
            </p>
            <p className="mt-0.5 text-xs text-signal-bright">
              Asking follow-up
            </p>
          </div>
        </div>

        <blockquote className="mt-7 max-w-[33ch] font-serif text-[clamp(1.75rem,2.45vw,2.35rem)] leading-[1.2] tracking-[-0.012em] text-[#F5F4EF]">
          &ldquo;If Redis drops a hot key under failover, how do you stop a
          thundering herd from saturating Postgres?&rdquo;
        </blockquote>

        {/* Subtle two-way candidate reply strip showing live spoken dialogue */}
        <div className="mt-7 max-w-[490px] rounded-xl border border-white/[0.08] bg-white/[0.035] px-4 py-3.5 backdrop-blur-xs">
          <div className="flex items-center justify-between text-[11px] text-[#ECEBE6]/55">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#ECEBE6]/80">
              <Mic className="size-3 text-signal-bright" aria-hidden="true" />
              <span>Candidate response</span>
            </span>
            <span className="font-mono tabular-nums">Live transcript</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#ECEBE6]/75">
            &ldquo;Coalesce concurrent cache misses with single-flight locking,
            and serve stale reads for 30s while one worker refills.&rdquo;
          </p>
        </div>
      </div>

      {/* Bottom architectural hairline ledger (zero boxed mini-cards) */}
      <div className="relative z-10 grid grid-cols-3 divide-x divide-white/[0.08] border-t border-white/[0.08] pt-5">
        {STUDIO_SIGNALS.map((item, index) => (
          <div
            key={item.label}
            className={index === 0 ? "pr-4" : index === 1 ? "px-4" : "pl-4"}
          >
            <p className="text-xs font-medium text-[#F2F1EC]">{item.label}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#ECEBE6]/50">
              {item.detail}
            </p>
          </div>
        ))}
      </div>
    </aside>
  );
}

/**
 * Compact dark acoustic header strip shown on mobile (< lg) so the
 * PrepAloud studio identity carries cleanly into narrow viewports.
 */
export function LoginStudioMobileStrip() {
  return (
    <div
      aria-hidden="true"
      className="mb-8 flex items-center gap-3.5 overflow-hidden rounded-2xl border border-stage-shell-border bg-stage-shell px-4 py-3.5 text-[#ECEBE6] shadow-[0_12px_30px_-14px_rgba(20,20,19,0.4)] lg:hidden"
    >
      <PrepAloudAvatar speaking className="size-11 shrink-0" />
      <div className="min-w-0">
        <p className="text-xs font-medium text-[#F5F4EF]">
          Live voice mock interviews
        </p>
        <p className="mt-0.5 truncate text-[11px] text-[#ECEBE6]/60">
          Real-time follow-ups and timestamped scorecards
        </p>
      </div>
    </div>
  );
}
