"use client";

import { Button, Input, Spinner } from "@heroui/react";
import { ArrowRight } from "lucide-react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useAnimate,
  useReducedMotion,
} from "motion/react";
import { type FormEvent, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import {
  captureClientEvent,
  captureClientException,
  getPostHogTracingHeaders,
} from "@/lib/posthog-client";
import { waitlistEmailSchema } from "@/lib/waitlist-schema";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

type SubmitState =
  | { status: "idle" }
  | { status: "submitting" }
  | { status: "error"; message: string }
  | {
      status: "success";
      message: string;
      alreadyJoined: boolean;
      submittedEmail: string;
    };

interface WaitlistFormProps {
  className?: string;
}

export function WaitlistForm({ className }: WaitlistFormProps) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<SubmitState>({ status: "idle" });
  const [sheenPulse, setSheenPulse] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const hasTrackedEmailStartRef = useRef(false);
  const hasTrackedEmailEnteredRef = useRef(false);
  const [pillScope, animatePill] = useAnimate();
  const prefersReducedMotion = useReducedMotion();
  const statusId = useId();

  const isSubmitting = state.status === "submitting";
  const isError = state.status === "error";

  function trackEmailInputProgress(nextValue: string) {
    if (nextValue.trim().length > 0 && !hasTrackedEmailStartRef.current) {
      hasTrackedEmailStartRef.current = true;
      captureClientEvent("waitlist_email_started", { source: "hero" });
    }

    if (
      !hasTrackedEmailEnteredRef.current &&
      waitlistEmailSchema.safeParse(nextValue).success
    ) {
      hasTrackedEmailEnteredRef.current = true;
      captureClientEvent("waitlist_email_entered", { source: "hero" });
    }
  }

  function triggerErrorShake() {
    if (prefersReducedMotion || !pillScope.current) return;
    void animatePill(
      pillScope.current,
      { x: [0, -5, 5, -3, 1.5, 0] },
      { duration: 0.28, ease: EASE_OUT },
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || isSubmitting) return;

    if (!prefersReducedMotion) {
      setSheenPulse((prev) => prev + 1);
    }

    const parsed = waitlistEmailSchema.safeParse(email);
    if (!parsed.success) {
      captureClientEvent("waitlist_validation_failed", {
        source: "hero",
        stage: "client",
      });
      setState({
        status: "error",
        message:
          parsed.error.issues[0]?.message ??
          "Enter a valid email address to reserve your spot.",
      });
      triggerErrorShake();
      inputRef.current?.focus();
      return;
    }

    trackEmailInputProgress(parsed.data);
    submittingRef.current = true;
    setState({ status: "submitting" });

    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getPostHogTracingHeaders(),
        },
        body: JSON.stringify({ email: parsed.data, source: "hero" }),
      });

      const rawText = await response.text();
      let data: {
        ok?: boolean;
        alreadyJoined?: boolean;
        message?: string;
        error?: string;
      } = {};

      if (rawText) {
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          data = {};
        }
      }

      if (!response.ok || !data.ok) {
        captureClientEvent("waitlist_submission_failed", {
          source: "hero",
          reason: "api_error",
          status: response.status,
        });
        const fallbackMessage =
          response.status === 429
            ? "Too many attempts. Please wait a minute and try again."
            : "Could not save your email right now. Try again.";
        setState({
          status: "error",
          message: data.error ?? fallbackMessage,
        });
        triggerErrorShake();
        inputRef.current?.focus();
        return;
      }

      setEmail("");
      setState({
        status: "success",
        alreadyJoined: Boolean(data.alreadyJoined),
        submittedEmail: parsed.data,
        message:
          data.message ??
          "You're on the waitlist. We'll email your invite soon.",
      });
    } catch (error) {
      captureClientEvent("waitlist_submission_failed", {
        source: "hero",
        reason: "network_error",
      });
      captureClientException(error, {
        component: "WaitlistForm",
        source: "hero",
      });
      setState({
        status: "error",
        message: "Connection lost before your email was saved. Try again.",
      });
      triggerErrorShake();
      inputRef.current?.focus();
    } finally {
      submittingRef.current = false;
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={cn(
          "relative flex min-h-[124px] w-full max-w-[436px] flex-col justify-center sm:min-h-[82px]",
          className,
        )}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {state.status === "success" ? (
            <motion.div
              key="success"
              role="status"
              aria-live="polite"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.96, filter: "blur(2px)" }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, scale: 1, filter: "blur(0px)" }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.96, filter: "blur(2px)" }
              }
              transition={{ duration: 0.24, ease: EASE_OUT }}
              className="flex flex-col items-center gap-2"
            >
              <div className="flex w-full items-center justify-center gap-2.5 rounded-full border border-rule bg-surface px-5 py-3 shadow-[0_8px_24px_-12px_rgba(20,20,19,0.14)]">
                <span className="relative flex size-5 shrink-0 items-center justify-center">
                  {!prefersReducedMotion ? (
                    <motion.span
                      aria-hidden="true"
                      initial={{ scale: 1, opacity: 0.45 }}
                      animate={{ scale: 1.85, opacity: 0 }}
                      transition={{ duration: 0.55, ease: EASE_OUT }}
                      className="pointer-events-none absolute inset-0 rounded-full bg-signal"
                    />
                  ) : null}
                  <motion.span
                    initial={prefersReducedMotion ? false : { scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={{
                      type: "spring",
                      stiffness: 480,
                      damping: 26,
                    }}
                    className="relative flex size-5 items-center justify-center rounded-full bg-ink text-canvas"
                  >
                    <svg
                      viewBox="0 0 12 12"
                      fill="none"
                      aria-hidden="true"
                      className="size-3"
                    >
                      <motion.path
                        d="M2.5 6.2 4.9 8.6 9.5 3.6"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={
                          prefersReducedMotion ? false : { pathLength: 0 }
                        }
                        animate={{ pathLength: 1 }}
                        transition={{
                          duration: 0.26,
                          delay: 0.08,
                          ease: EASE_OUT,
                        }}
                      />
                    </svg>
                  </motion.span>
                </span>
                <p className="text-sm font-medium text-ink">
                  {state.alreadyJoined
                    ? "You're already on the list — your invite is on the way."
                    : state.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  hasTrackedEmailStartRef.current = false;
                  hasTrackedEmailEnteredRef.current = false;
                  setState({ status: "idle" });
                  window.requestAnimationFrame(() => inputRef.current?.focus());
                }}
                className="relative inline-flex min-h-8 cursor-pointer items-center rounded-full px-3 text-[13px] font-medium text-ink-muted underline decoration-rule underline-offset-4 touch-manipulation select-none transition-[color] duration-150 before:absolute before:-inset-y-1.5 before:inset-x-0 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                Use a different email
              </button>
            </motion.div>
          ) : (
            <motion.form
              key="form"
              onSubmit={handleSubmit}
              noValidate
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, filter: "blur(2px)" }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, filter: "blur(0px)" }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, filter: "blur(2px)" }
              }
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="w-full space-y-2"
            >
              <div
                ref={pillScope}
                className={cn(
                  "flex flex-col gap-2 rounded-[28px] border bg-surface p-1.5 shadow-[0_12px_32px_-16px_rgba(20,20,19,0.12),0_1px_3px_rgba(20,20,19,0.05)] transition-[border-color,box-shadow] duration-150 forced-colors:focus-within:outline-2 forced-colors:focus-within:outline-offset-2 forced-colors:focus-within:outline-[Highlight] sm:flex-row sm:items-center sm:rounded-full",
                  isError
                    ? "border-danger-ink/55 shadow-[0_12px_28px_-14px_rgba(168,68,36,0.18),0_0_0_3px_rgba(168,68,36,0.1)]"
                    : "border-rule focus-within:border-ink/45 focus-within:shadow-[0_14px_34px_-16px_rgba(20,20,19,0.16),0_0_0_3px_rgba(20,20,19,0.06)]",
                )}
              >
                <Input
                  ref={inputRef}
                  id="waitlist-email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  enterKeyHint="send"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  maxLength={320}
                  placeholder="you@company.com"
                  aria-label="Email address"
                  aria-invalid={isError}
                  aria-describedby={statusId}
                  value={email}
                  disabled={isSubmitting}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setEmail(nextValue);
                    trackEmailInputProgress(nextValue);
                    if (state.status === "error") {
                      setState({ status: "idle" });
                    }
                  }}
                  className="input--waitlist min-h-11 flex-none scroll-mt-32 border-0 pl-4 pr-3 text-base sm:flex-1 sm:pl-5 sm:text-[15px]"
                />

                <Button
                  type="submit"
                  isPending={isSubmitting}
                  className="button--brand h-11 w-full shrink-0 rounded-full px-5 text-sm font-semibold touch-manipulation select-none sm:w-auto sm:px-6"
                >
                  {sheenPulse > 0 ? (
                    <span
                      key={sheenPulse}
                      aria-hidden="true"
                      className="cta-sheen-active pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                    />
                  ) : null}
                  <span className="relative grid place-items-center">
                    <span
                      className={cn(
                        "col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-[opacity,transform] duration-150 ease-[var(--ease-out)]",
                        isSubmitting
                          ? "pointer-events-none -translate-y-1 opacity-0"
                          : "translate-y-0 opacity-100",
                      )}
                    >
                      <span>Join waitlist</span>
                      <ArrowRight
                        className="cta-arrow size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </span>
                    <span
                      aria-hidden={!isSubmitting}
                      className={cn(
                        "col-start-1 row-start-1 inline-flex items-center gap-2 transition-[opacity,transform] duration-150 ease-[var(--ease-out)]",
                        isSubmitting
                          ? "translate-y-0 opacity-100"
                          : "pointer-events-none translate-y-1 opacity-0",
                      )}
                    >
                      <span className="flex size-4 items-center justify-center">
                        {isSubmitting ? (
                          <Spinner
                            color="current"
                            size="sm"
                            className="motion-reduce:animate-none"
                          />
                        ) : null}
                      </span>
                      <span>Joining…</span>
                    </span>
                  </span>
                </Button>
              </div>

              <div id={statusId} className="relative min-h-[1.35rem]">
                <AnimatePresence mode="popLayout" initial={false}>
                  {isError ? (
                    <motion.p
                      key="error"
                      role="alert"
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: -3 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16, ease: EASE_OUT }}
                      className="text-center text-[13px] font-medium leading-snug text-danger-ink"
                    >
                      {state.message}
                    </motion.p>
                  ) : (
                    <motion.p
                      key="hint"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16, ease: EASE_OUT }}
                      className="text-center text-[13px] leading-snug text-ink-muted"
                    >
                      Rolling early-access invites — no spam, private audio.
                    </motion.p>
                  )}
                </AnimatePresence>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
