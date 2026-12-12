"use client";

import { Mic, MicOff, Volume2 } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import {
  PrepAloudAvatar,
  PrepAloudLogo,
  PrepAloudMark,
} from "@/components/logo";
import { cn } from "@/lib/cn";

const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

function formatTimer(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function LiveInterviewTimer() {
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(null);

  useEffect(() => {
    // Randomize start time between 01:00 (60s) and 10:00 (600s) on every visit/refresh.
    const initial = Math.floor(Math.random() * 541) + 60;
    const initTimer = window.setTimeout(() => {
      setElapsedSeconds(initial);
    }, 0);

    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => (prev === null ? initial + 1 : prev + 1));
    }, 1000);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);

  return (
    <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-ink-muted sm:text-xs">
      <span
        className="size-1.5 animate-pulse rounded-full bg-brand-rose sm:size-2"
        aria-hidden="true"
      />
      <span className="min-w-[3.1rem] text-right">
        {elapsedSeconds === null ? "04:12" : formatTimer(elapsedSeconds)}
      </span>
    </div>
  );
}

export function HeroStage() {
  const [activeSpeaker, setActiveSpeaker] = useState<"ai" | "candidate">("ai");
  const [micOn, setMicOn] = useState(true);

  const aiSpeaking = activeSpeaker === "ai";

  return (
    <MotionConfig reducedMotion="user">
      <main className="hero-canvas-bg relative flex h-dvh min-h-[680px] w-full flex-col justify-between overflow-hidden">
        {/* Top brand header */}
        <motion.header
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
          className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-center px-5 pt-5 sm:px-8 sm:pt-7"
        >
          <PrepAloudLogo markClassName="size-7" />
        </motion.header>

        {/* Centered Hero Copy + Waitlist */}
        <section className="mx-auto flex w-full max-w-4xl shrink-0 flex-col items-center px-5 pt-5 pb-6 text-center sm:px-6 sm:pt-7 sm:pb-8">
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.08, ease: EASE_OUT_EXPO }}
            className="text-[clamp(2.1rem,5vw,3.95rem)] font-bold leading-[1.06] tracking-[-0.04em] text-ink"
          >
            Practice interviews
            <br />
            like the real call.
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.18, ease: EASE_OUT_EXPO }}
            className="mt-3.5 max-w-[440px] text-[14.5px] leading-relaxed text-ink-muted sm:mt-4 sm:text-[16.5px]"
          >
            Speak through technical and behavioral rounds live with an AI
            interviewer before the real panel.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.28, ease: EASE_OUT_EXPO }}
            className="mt-5 flex w-full justify-center sm:mt-6"
          >
            <WaitlistForm />
          </motion.div>
        </section>

        {/* Wider, richly shadowed 3/4-visible Split Interview Dashboard */}
        <motion.section
          aria-label="Live AI mock interview call"
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.85, delay: 0.34, ease: EASE_OUT_EXPO }}
          className="relative mx-auto flex min-h-0 w-full max-w-[1160px] flex-1 flex-col px-3 sm:px-8"
        >
          {/* Warm ambient elevation shadow halo beneath the top bezel */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 -top-4 h-24 rounded-full bg-gradient-to-r from-[#FF6B3D]/18 via-[#F43F5E]/16 to-[#8B5CF6]/18 blur-2xl"
          />

          <div className="relative flex min-h-0 flex-1 flex-col rounded-t-[22px] border border-b-0 border-white/80 bg-white/92 p-1.5 pb-0 shadow-[0_-18px_50px_-14px_rgba(244,63,94,0.14),0_-8px_30px_-8px_rgba(22,17,29,0.12),0_0_0_1px_rgba(22,17,29,0.06)] backdrop-blur-md sm:rounded-t-[28px] sm:p-2.5 sm:pb-0">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[16px] border border-b-0 border-rule bg-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] sm:rounded-t-[20px]">
              {/* Call window chrome */}
              <div className="flex shrink-0 items-center justify-between border-b border-rule px-3 py-2 sm:px-5 sm:py-2.5">
                <div className="flex items-center gap-2">
                  <PrepAloudMark className="size-4 sm:size-5" />
                  <span className="text-[11.5px] font-semibold tracking-[-0.01em] text-ink sm:text-[13px]">
                    System Design Round
                  </span>
                </div>

                <div className="flex items-center gap-2 sm:gap-3">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => setMicOn((prev) => !prev)}
                    aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors sm:gap-1.5 sm:px-2.5 sm:py-1 sm:text-[11px]",
                      micOn
                        ? "border-rule bg-canvas text-ink hover:border-brand-rose/45"
                        : "border-danger-ink/25 bg-danger-ink/8 text-danger-ink",
                    )}
                  >
                    {micOn ? (
                      <Mic className="size-2.5 text-brand-rose sm:size-3" />
                    ) : (
                      <MicOff className="size-2.5 sm:size-3" />
                    )}
                    <span>{micOn ? "Mic on" : "Muted"}</span>
                  </motion.button>

                  <LiveInterviewTimer />
                </div>
              </div>

              {/* 50/50 Split Tiles: Left = AI Interviewer, Right = Real Person
                  Content is vertically centered inside the visible viewport while bottom extends cleanly off-edge */}
              <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 bg-[#F6F3F8] p-2 pb-0 sm:gap-4 sm:p-4 sm:pb-0">
                {/* LEFT HALF: AI Interviewer */}
                <button
                  type="button"
                  onClick={() => setActiveSpeaker("ai")}
                  className={cn(
                    "group relative flex h-full w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-t-xl rounded-b-none bg-[#150E22] px-2.5 pt-10 pb-6 text-left transition-all sm:rounded-t-2xl sm:px-6 sm:pt-12 sm:pb-8",
                    aiSpeaking
                      ? "ring-2 ring-brand-rose ring-offset-2 ring-offset-[#F6F3F8]"
                      : "ring-1 ring-white/10 hover:ring-white/25",
                  )}
                >
                  {/* Warm coral-rose-violet velvet studio backdrop */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(244,63,94,0.24),rgba(139,92,246,0.14)_38%,rgba(21,14,34,0.98)_72%)]"
                  />

                  {/* Top-left speaker badge */}
                  <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5 rounded-full border border-white/14 bg-black/40 px-2.5 py-1 text-[10.5px] font-medium text-white backdrop-blur-md sm:top-3.5 sm:left-3.5 sm:px-3 sm:text-xs">
                    <Volume2 className="size-3 text-[#FFB057] sm:size-3.5" />
                    <span>PrepAloud AI</span>
                    <span className="hidden text-[11px] text-white/65 sm:inline">
                      {aiSpeaking ? "Speaking" : "Listening"}
                    </span>
                  </div>

                  {/* Centered AI Avatar + Live Transcript (zero wasted void below) */}
                  <div className="relative z-10 flex w-full flex-col items-center gap-4 sm:gap-5">
                    <PrepAloudAvatar speaking={aiSpeaking} />

                    <div className="w-full max-w-[420px] rounded-xl border border-white/12 bg-[#0F0A1A]/75 px-3 py-2 text-center shadow-[0_8px_24px_-8px_rgba(0,0,0,0.45)] backdrop-blur-md sm:px-4 sm:py-2.5">
                      <p className="text-[10.5px] leading-snug text-white/92 sm:text-[13px] sm:leading-relaxed">
                        “How would you keep login codes fast during a 10×
                        spike?”
                      </p>
                    </div>
                  </div>
                </button>

                {/* RIGHT HALF: Real Candidate Attending Interview */}
                <button
                  type="button"
                  onClick={() => setActiveSpeaker("candidate")}
                  className={cn(
                    "group relative h-full w-full cursor-pointer overflow-hidden rounded-t-xl rounded-b-none bg-[#E6E2EC] text-left transition-all sm:rounded-t-2xl",
                    !aiSpeaking
                      ? "ring-2 ring-brand-rose ring-offset-2 ring-offset-[#F6F3F8]"
                      : "ring-1 ring-black/10 hover:ring-black/20",
                  )}
                >
                  <Image
                    src="/candidate-call.jpg"
                    alt="Candidate attending a live mock interview"
                    fill
                    priority
                    sizes="(max-width: 640px) 50vw, 560px"
                    quality={92}
                    className="object-cover object-[50%_20%] sm:object-[50%_18%]"
                  />

                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/35 to-transparent"
                  />

                  <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[10.5px] font-medium text-white backdrop-blur-md sm:top-3.5 sm:left-3.5 sm:px-3 sm:text-xs">
                    {micOn ? (
                      <Mic className="size-3 text-emerald-300 sm:size-3.5" />
                    ) : (
                      <MicOff className="size-3 text-rose-300 sm:size-3.5" />
                    )}
                    <span>You</span>
                    <span className="hidden text-[11px] text-white/75 sm:inline">
                      {!micOn ? "Muted" : !aiSpeaking ? "Speaking" : "Listening"}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </motion.section>
      </main>
    </MotionConfig>
  );
}
