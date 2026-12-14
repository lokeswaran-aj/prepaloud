import { cn } from "@/lib/cn";

interface PrepAloudMarkProps {
  className?: string;
}

/**
 * PrepAloud Signal Crest (Concept F):
 * Monochrome geometric P / A architectural monogram separated by a diagonal cut.
 */
export function PrepAloudMark({ className }: PrepAloudMarkProps) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={cn("size-7 shrink-0", className)}
    >
      <path
        d="M8 33V11C8 8.24 10.24 6 13 6H20.5C24.5 6 26.8 10.55 24.4 13.75L14.5 26.95V33H8Z"
        className="fill-ink"
      />
      <path
        d="M19.8 25.5L26.8 16.2C27.9 14.7 30.2 15.5 30.2 17.35V33H24.2V26.2L19.8 25.5Z"
        className="fill-ink"
      />
    </svg>
  );
}

interface PrepAloudAvatarProps {
  speaking?: boolean;
  tone?: "dark" | "adaptive";
  className?: string;
}

/**
 * GPU-composited AI Interviewer voice medallion.
 * Runs CSS keyframe scaleY animations strictly while `speaking` is true,
 * settling cleanly to rest with zero main-thread rAF loops when listening.
 */
export function PrepAloudAvatar({
  speaking = true,
  tone = "dark",
  className,
}: PrepAloudAvatarProps) {
  const isAdaptive = tone === "adaptive";
  return (
    <div
      data-speaking={speaking ? "true" : "false"}
      className={cn(
        "relative flex size-16 items-center justify-center sm:size-20 md:size-22",
        className,
      )}
    >
      {/* Pre-feathered studio blue vocal aura (zero runtime filter: blur) */}
      <span
        aria-hidden="true"
        className="voice-aura pointer-events-none absolute -inset-5 rounded-full"
      />

      {/* Acoustic ring with signal blue bars */}
      <div
        className={cn(
          "relative flex size-full items-center justify-center rounded-full border transition-[border-color,background-color] duration-200 ease-[var(--ease-out)]",
          speaking
            ? isAdaptive
              ? "border-signal/40 bg-signal/10"
              : "border-signal/40 bg-signal/14 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            : isAdaptive
              ? "border-rule bg-surface-subtle"
              : "border-white/10 bg-white/[0.03]",
        )}
      >
        <div
          aria-hidden="true"
          className="flex h-[52%] items-center justify-center gap-[4px] sm:gap-[5px]"
        >
          <span
            className={cn(
              "voice-bar voice-bar--1 h-[44%] w-[4px] rounded-full transition-[background-color] duration-200 sm:w-[4.5px]",
              speaking
                ? isAdaptive
                  ? "bg-signal"
                  : "bg-signal-bright"
                : isAdaptive
                  ? "bg-ink-muted/45"
                  : "bg-white/40",
            )}
          />
          <span
            className={cn(
              "voice-bar voice-bar--2 h-[96%] w-[4px] rounded-full transition-[background-color] duration-200 sm:w-[4.5px]",
              speaking
                ? isAdaptive
                  ? "bg-signal"
                  : "bg-signal-bright"
                : isAdaptive
                  ? "bg-ink-muted/45"
                  : "bg-white/40",
            )}
          />
          <span
            className={cn(
              "voice-bar voice-bar--3 h-[64%] w-[4px] rounded-full transition-[background-color] duration-200 sm:w-[4.5px]",
              speaking
                ? isAdaptive
                  ? "bg-signal"
                  : "bg-signal-bright"
                : isAdaptive
                  ? "bg-ink-muted/45"
                  : "bg-white/40",
            )}
          />
          <span
            className={cn(
              "voice-bar voice-bar--4 h-[34%] w-[4px] rounded-full transition-[background-color] duration-200 sm:w-[4.5px]",
              speaking
                ? isAdaptive
                  ? "bg-signal"
                  : "bg-signal-bright"
                : isAdaptive
                  ? "bg-ink-muted/45"
                  : "bg-white/40",
            )}
          />
        </div>
      </div>
    </div>
  );
}

interface PrepAloudLogoProps {
  className?: string;
  markClassName?: string;
  showWordmark?: boolean;
}

export function PrepAloudLogo({
  className,
  markClassName,
  showWordmark = true,
}: PrepAloudLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <PrepAloudMark className={markClassName} />
      {showWordmark && (
        <span
          translate="no"
          className="font-sans text-[1.1rem] font-semibold tracking-[-0.025em] text-ink"
        >
          PrepAloud
        </span>
      )}
    </span>
  );
}
