"use client";

import { motion } from "motion/react";
import { useId } from "react";
import { cn } from "@/lib/cn";

interface PrepAloudMarkProps {
  className?: string;
}

/**
 * PrepAloud Voice AI mark:
 * Sculptural 4-bar asymmetric soundwave cluster paired with a crisp
 * 4-point AI spark in a warm Sunset Amber → Electric Rose → Violet gradient.
 * Doubles as the living animated AI Interviewer avatar.
 */
export function PrepAloudMark({ className }: PrepAloudMarkProps) {
  const waveGrad = useId();
  const sparkGrad = useId();

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={cn("size-7 shrink-0", className)}
    >
      <defs>
        <linearGradient
          id={waveGrad}
          x1="5"
          y1="7"
          x2="35"
          y2="33"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FF9B42" />
          <stop offset="50%" stopColor="#FF4769" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient
          id={sparkGrad}
          x1="26"
          y1="6"
          x2="35"
          y2="16"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFB84D" />
          <stop offset="100%" stopColor="#FF5E6C" />
        </linearGradient>
      </defs>

      <rect x="6" y="15.5" width="5.2" height="11.5" rx="2.6" fill={`url(#${waveGrad})`} />
      <rect x="13.4" y="7.5" width="5.2" height="25" rx="2.6" fill={`url(#${waveGrad})`} />
      <rect x="20.8" y="12.5" width="5.2" height="17.5" rx="2.6" fill={`url(#${waveGrad})`} />
      <rect x="28.2" y="18.5" width="5.2" height="8.5" rx="2.6" fill={`url(#${waveGrad})`} />

      <path
        d="M30.8 6.5c.34 2.3 1.1 3.06 3.4 3.4-2.3.34-3.06 1.1-3.4 3.4-.34-2.3-1.1-3.06-3.4-3.4 2.3-.34 3.06-1.1 3.4-3.4Z"
        fill={`url(#${sparkGrad})`}
      />
    </svg>
  );
}

interface PrepAloudAvatarProps {
  speaking?: boolean;
  className?: string;
}

/**
 * Animated AI Interviewer Avatar built directly from the PrepAloud mark.
 */
export function PrepAloudAvatar({
  speaking = true,
  className,
}: PrepAloudAvatarProps) {
  const waveGrad = useId();
  const sparkGrad = useId();

  return (
    <div
      className={cn(
        "relative flex size-20 items-center justify-center sm:size-28",
        className,
      )}
    >
      {/* Living multi-hue vocal aura */}
      <motion.span
        aria-hidden="true"
        animate={
          speaking
            ? { scale: [1, 1.28, 1], opacity: [0.46, 0.16, 0.46] }
            : { scale: 1.04, opacity: 0.18 }
        }
        transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" }}
        className="pointer-events-none absolute -inset-2 rounded-full bg-gradient-to-tr from-[#FF7A45]/45 via-[#F43F5E]/40 to-[#8B5CF6]/45 blur-2xl"
      />

      {/* Sculpted dark velvet glass medallion */}
      <div className="relative flex size-full items-center justify-center rounded-full border border-white/16 bg-gradient-to-b from-[#251A36]/95 to-[#150E22]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_20px_48px_-10px_rgba(244,63,94,0.48)] backdrop-blur-md">
        <svg
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
          className="size-[64%]"
        >
          <defs>
            <linearGradient
              id={waveGrad}
              x1="5"
              y1="7"
              x2="35"
              y2="33"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#FFB057" />
              <stop offset="50%" stopColor="#FF4F73" />
              <stop offset="100%" stopColor="#A78BFA" />
            </linearGradient>
            <linearGradient
              id={sparkGrad}
              x1="26"
              y1="6"
              x2="35"
              y2="16"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#FFE082" />
              <stop offset="100%" stopColor="#FF7A59" />
            </linearGradient>
          </defs>

          <motion.rect
            x="6"
            y="15.5"
            width="5.2"
            height="11.5"
            rx="2.6"
            fill={`url(#${waveGrad})`}
            style={{ transformOrigin: "8.6px 21.25px" }}
            animate={
              speaking
                ? { scaleY: [0.65, 1.32, 0.78, 1.15, 0.65] }
                : { scaleY: 0.72 }
            }
            transition={{ duration: 1.3, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.rect
            x="13.4"
            y="7.5"
            width="5.2"
            height="25"
            rx="2.6"
            fill={`url(#${waveGrad})`}
            style={{ transformOrigin: "16px 20px" }}
            animate={
              speaking
                ? { scaleY: [0.76, 1.08, 0.62, 1.02, 0.76] }
                : { scaleY: 0.62 }
            }
            transition={{
              duration: 1.12,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.1,
            }}
          />
          <motion.rect
            x="20.8"
            y="12.5"
            width="5.2"
            height="17.5"
            rx="2.6"
            fill={`url(#${waveGrad})`}
            style={{ transformOrigin: "23.4px 21.25px" }}
            animate={
              speaking
                ? { scaleY: [0.68, 1.24, 0.64, 1.16, 0.68] }
                : { scaleY: 0.68 }
            }
            transition={{
              duration: 1.38,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.2,
            }}
          />
          <motion.rect
            x="28.2"
            y="18.5"
            width="5.2"
            height="8.5"
            rx="2.6"
            fill={`url(#${waveGrad})`}
            style={{ transformOrigin: "30.8px 22.75px" }}
            animate={
              speaking
                ? { scaleY: [0.72, 1.4, 0.7, 1.22, 0.72] }
                : { scaleY: 0.78 }
            }
            transition={{
              duration: 1.22,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.28,
            }}
          />

          <motion.path
            d="M30.8 6.5c.34 2.3 1.1 3.06 3.4 3.4-2.3.34-3.06 1.1-3.4 3.4-.34-2.3-1.1-3.06-3.4-3.4 2.3-.34 3.06-1.1 3.4-3.4Z"
            fill={`url(#${sparkGrad})`}
            style={{ transformOrigin: "30.8px 9.9px" }}
            animate={
              speaking
                ? { scale: [0.9, 1.18, 0.9], opacity: [0.82, 1, 0.82] }
                : { scale: 0.92, opacity: 0.65 }
            }
            transition={{ duration: 2.1, repeat: Infinity, ease: "easeInOut" }}
          />
        </svg>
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
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <PrepAloudMark className={markClassName} />
      {showWordmark && (
        <span className="font-sans text-[1.15rem] font-bold tracking-[-0.03em] text-ink">
          PrepAloud
        </span>
      )}
    </span>
  );
}
