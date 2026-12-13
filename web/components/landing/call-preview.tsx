"use client";

import { Mic, Volume2 } from "lucide-react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { PrepAloudAvatar } from "@/components/logo";
import { cn } from "@/lib/cn";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

const AI_LINE =
  "“If Redis evicts a hot key under failover, how do you stop a thundering herd from hitting Postgres?”";

const CANDIDATE_LINE =
  "“I’d coalesce concurrent misses with single-flight locking and serve stale for 30s while one worker refills.”";

function formatTimer(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function LiveInterviewTimer() {
  const [elapsedSeconds, setElapsedSeconds] = useState(252);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <span className="min-w-[3.1rem] shrink-0 text-right font-mono text-xs tabular-nums text-[#ECEBE6]/65">
      {formatTimer(elapsedSeconds)}
    </span>
  );
}

export function CallPreview() {
  const prefersReducedMotion = useReducedMotion();
  const [activeSpeaker, setActiveSpeaker] = useState<"ai" | "candidate">("ai");

  // Gentle, natural ambient turn-taking cadence (paused under prefers-reduced-motion)
  useEffect(() => {
    if (prefersReducedMotion) return;
    const interval = window.setInterval(() => {
      setActiveSpeaker((prev) => (prev === "ai" ? "candidate" : "ai"));
    }, 5200);
    return () => window.clearInterval(interval);
  }, [prefersReducedMotion]);

  const aiSpeaking = prefersReducedMotion ? true : activeSpeaker === "ai";
  const candidateSpeaking = !aiSpeaking;

  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-label="Live AI mock interview call glimpse"
        className="hero-enter-stage relative mx-auto w-full max-w-[920px] px-4 sm:px-6"
      >
        {/* Single-frame dark Bauhaus studio call shell (exact concentric radii: 20px shell - 10px padding = 10px tiles) */}
        <div className="overflow-hidden rounded-[18px] border border-stage-shell-border bg-stage-shell p-2 text-[#ECEBE6] shadow-[0_24px_60px_-24px_rgba(20,20,19,0.28),0_4px_16px_-6px_rgba(20,20,19,0.12)] sm:rounded-[20px] sm:p-2.5">
          {/* Ultra-slim studio chrome bar — Braun amber live signal + session title + timer */}
          <div className="flex h-[34px] items-center justify-between px-2 pb-1.5 sm:h-[36px] sm:px-2.5 sm:pb-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="size-2 shrink-0 rounded-full bg-signal shadow-[0_0_0_3px_rgba(227,155,53,0.2)]"
                aria-hidden="true"
              />
              <span className="truncate text-xs font-medium tracking-[-0.01em] text-[#F2F1EC]">
                System Design
              </span>
              <span
                aria-hidden="true"
                className="hidden text-white/25 sm:inline"
              >
                /
              </span>
              <span className="hidden truncate font-mono text-xs text-[#ECEBE6]/60 sm:inline">
                Staff Backend
              </span>
            </div>

            <LiveInterviewTimer />
          </div>

          {/* Mobile (<640px): Native FaceTime-style PiP call frame (~256px tall, zero scroll bloat) */}
          <div className="sm:hidden">
            <div className="relative flex h-[256px] w-full flex-col items-center justify-between overflow-hidden rounded-[10px] bg-stage-ai-bg px-3.5 pt-3.5 pb-3.5">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] border border-white/[0.08]"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-0 z-20 rounded-[inherit] border border-signal/55 transition-[opacity] duration-200 ease-[var(--ease-out)]",
                  aiSpeaking ? "opacity-100" : "opacity-0",
                )}
              />

              {/* Top row: AI badge left + floating Candidate PiP right */}
              <div className="relative z-10 flex w-full items-start justify-between">
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-[#121211]/75 px-2.5 py-1 text-xs font-medium text-[#F2F1EC] backdrop-blur-sm">
                  <Volume2
                    className={cn(
                      "size-3.5 shrink-0 transition-[color] duration-200",
                      aiSpeaking ? "text-signal-bright" : "text-white/50",
                    )}
                    aria-hidden="true"
                  />
                  <span translate="no">PrepAloud AI</span>
                  <span
                    className={cn(
                      "text-xs transition-[color] duration-200",
                      aiSpeaking ? "text-signal-bright" : "text-white/55",
                    )}
                  >
                    {aiSpeaking ? "Speaking" : "Listening"}
                  </span>
                </div>

                {/* Top-right floating Candidate PiP tile */}
                <div className="relative h-[94px] w-[76px] shrink-0 overflow-hidden rounded-[9px] bg-stage-candidate-bg shadow-[0_10px_24px_-6px_rgba(0,0,0,0.6)]">
                  <Image
                    src="/candidate-call.jpg"
                    alt="Candidate speaking during a live mock interview"
                    fill
                    loading="eager"
                    fetchPriority="high"
                    sizes="76px"
                    quality={92}
                    className="object-cover object-[50%_15%]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] border border-white/20"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 z-20 rounded-[inherit] border-2 border-signal/80 transition-[opacity] duration-200 ease-[var(--ease-out)]",
                      candidateSpeaking ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/75 to-transparent"
                  />
                  <span className="absolute bottom-1 left-1.5 z-10 inline-flex items-center gap-1 text-[10px] font-medium text-[#F2F1EC]">
                    <Mic
                      className={cn(
                        "size-2.5 transition-[color] duration-200",
                        candidateSpeaking
                          ? "text-signal-bright"
                          : "text-white/60",
                      )}
                      aria-hidden="true"
                    />
                    <span>You</span>
                    <span
                      data-active={candidateSpeaking ? "true" : "false"}
                      aria-hidden="true"
                      className={cn(
                        "flex h-2.5 items-end gap-[1.5px] transition-[opacity] duration-150",
                        candidateSpeaking ? "opacity-100" : "opacity-0",
                      )}
                    >
                      <span className="mic-meter-bar mic-meter-bar--1 h-full w-[1.5px] rounded-full bg-signal-bright" />
                      <span className="mic-meter-bar mic-meter-bar--2 h-full w-[1.5px] rounded-full bg-signal-bright" />
                      <span className="mic-meter-bar mic-meter-bar--3 h-full w-[1.5px] rounded-full bg-signal-bright" />
                    </span>
                  </span>
                </div>
              </div>

              {/* Centered AI Voice Medallion */}
              <div className="pointer-events-none absolute inset-x-0 top-[44%] z-10 flex -translate-y-1/2 justify-center pr-10">
                <PrepAloudAvatar
                  speaking={aiSpeaking}
                  className="size-[68px]"
                />
              </div>

              {/* Live active speaker transcript on mobile */}
              <div className="relative z-10 flex min-h-[60px] w-full items-center justify-center rounded-[8px] border border-white/[0.08] bg-stage-ai-card/85 px-3 py-2 text-center backdrop-blur-sm">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.p
                    key={aiSpeaking ? "m-ai" : "m-you"}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, filter: "blur(2px)" }
                    }
                    animate={{ opacity: 1, filter: "blur(0px)" }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, filter: "blur(2px)" }
                    }
                    transition={{ duration: 0.2, ease: EASE_OUT }}
                    className="text-pretty text-xs leading-snug text-[#EAE9E4]"
                  >
                    <span className="mr-1.5 font-mono text-[11px] text-signal-bright">
                      {aiSpeaking ? "AI:" : "You:"}
                    </span>
                    {aiSpeaking ? AI_LINE : CANDIDATE_LINE}
                  </motion.p>
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* Desktop (>=640px): Calm 50/50 Bauhaus studio split with two-way live transcripts */}
          <div className="hidden grid-cols-2 gap-2.5 sm:grid sm:h-[316px] lg:h-[340px]">
            {/* LEFT TILE: AI Interviewer */}
            <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden rounded-[12px] bg-stage-ai-bg px-4 pt-3.5 pb-4">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] border border-white/[0.07]"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-0 z-20 rounded-[inherit] border border-signal/55 transition-[opacity] duration-200 ease-[var(--ease-out)]",
                  aiSpeaking ? "opacity-100" : "opacity-0",
                )}
              />

              {/* Top bar: speaker badge left + speaking signal right */}
              <div className="relative z-10 flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-[#121211]/75 px-2.5 py-1 text-xs font-medium text-[#F2F1EC] backdrop-blur-sm">
                  <Volume2
                    className={cn(
                      "size-3.5 shrink-0 transition-[color] duration-200",
                      aiSpeaking ? "text-signal-bright" : "text-white/50",
                    )}
                    aria-hidden="true"
                  />
                  <span translate="no">PrepAloud AI</span>
                </span>
                <span
                  className={cn(
                    "inline-flex min-w-[4.75rem] items-center justify-center whitespace-nowrap rounded-full border border-white/10 bg-[#121211]/75 px-2.5 py-1 text-xs font-medium backdrop-blur-sm transition-[color] duration-200",
                    aiSpeaking ? "text-signal-bright" : "text-white/55",
                  )}
                >
                  {aiSpeaking ? "Speaking" : "Listening"}
                </span>
              </div>

              {/* Optical-center GPU-composited AI Avatar */}
              <div className="relative z-10 my-auto">
                <PrepAloudAvatar speaking={aiSpeaking} className="size-22" />
              </div>

              {/* Live AI transcript */}
              <div
                className={cn(
                  "relative z-10 w-full rounded-[10px] border border-white/[0.08] bg-stage-ai-card/85 px-3.5 py-2.5 text-left backdrop-blur-sm transition-[opacity] duration-200 ease-[var(--ease-out)]",
                  aiSpeaking ? "opacity-100" : "opacity-65",
                )}
              >
                <p className="text-pretty text-[12.5px] leading-relaxed text-[#EAE9E4]">
                  {AI_LINE}
                </p>
              </div>
            </div>

            {/* RIGHT TILE: Candidate Portrait + Live Human Transcript */}
            <div className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-[12px] bg-stage-candidate-bg px-4 pt-3.5 pb-4">
              <Image
                src="/candidate-call.jpg"
                alt="Candidate speaking during a live mock interview"
                fill
                loading="eager"
                fetchPriority="high"
                sizes="(max-width: 920px) calc(50vw - 40px), 438px"
                quality={92}
                className="object-cover object-[50%_15%]"
              />

              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/28 via-black/[0.04] to-black/72"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] border border-white/[0.08]"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-0 z-20 rounded-[inherit] border border-signal/60 transition-[opacity] duration-200 ease-[var(--ease-out)]",
                  candidateSpeaking ? "opacity-100" : "opacity-0",
                )}
              />

              {/* Top bar: You badge left + Speaking / Listening pill right */}
              <div className="relative z-10 flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/12 bg-[#121211]/72 px-2.5 py-1 text-xs font-medium text-[#F2F1EC] backdrop-blur-sm">
                  <Mic
                    className={cn(
                      "size-3.5 shrink-0 transition-[color] duration-200",
                      candidateSpeaking
                        ? "text-signal-bright"
                        : "text-white/60",
                    )}
                    aria-hidden="true"
                  />
                  <span>You</span>
                </span>

                <span
                  className={cn(
                    "inline-flex min-w-[4.75rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/12 bg-[#121211]/72 px-2.5 py-1 text-xs font-medium backdrop-blur-sm transition-[color] duration-200",
                    candidateSpeaking ? "text-signal-bright" : "text-white/65",
                  )}
                >
                  <span>{candidateSpeaking ? "Speaking" : "Listening"}</span>
                  <span
                    data-active={candidateSpeaking ? "true" : "false"}
                    aria-hidden="true"
                    className={cn(
                      "flex h-2.5 items-end gap-[1.5px] transition-[opacity] duration-150 ease-[var(--ease-out)]",
                      candidateSpeaking ? "opacity-100" : "hidden opacity-0",
                    )}
                  >
                    <span className="mic-meter-bar mic-meter-bar--1 h-full w-[1.5px] rounded-full bg-signal-bright" />
                    <span className="mic-meter-bar mic-meter-bar--2 h-full w-[1.5px] rounded-full bg-signal-bright" />
                    <span className="mic-meter-bar mic-meter-bar--3 h-full w-[1.5px] rounded-full bg-signal-bright" />
                  </span>
                </span>
              </div>

              {/* Live Human Transcript */}
              <div
                className={cn(
                  "relative z-10 w-full rounded-[10px] border border-white/10 bg-[#10100F]/75 px-3.5 py-2.5 text-left backdrop-blur-sm transition-[opacity] duration-200 ease-[var(--ease-out)]",
                  candidateSpeaking ? "opacity-100" : "opacity-75",
                )}
              >
                <p className="text-pretty text-[12.5px] leading-relaxed text-[#EAE9E4]">
                  {CANDIDATE_LINE}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}
