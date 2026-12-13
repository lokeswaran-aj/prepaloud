"use client";

import { Button, Input } from "@heroui/react";
import { Check, Loader2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useRef, useState } from "react";
import { z } from "zod";
import { cn } from "@/lib/cn";
import {
  captureClientEvent,
  captureClientException,
  getPostHogTracingHeaders,
} from "@/lib/posthog-client";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email address is too long.")
  .pipe(z.email("Enter a valid email address to reserve your spot."))
  .refine(
    (email) => (email.split("@")[0]?.length ?? 0) <= 64,
    "Email address is too long.",
  );

type SubmitState =
  | { status: "idle" }
  | { status: "submitting" }
  | { status: "error"; message: string }
  | { status: "success"; message: string; alreadyJoined: boolean };

interface WaitlistFormProps {
  className?: string;
}

export function WaitlistForm({ className }: WaitlistFormProps) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<SubmitState>({ status: "idle" });
  const hasTrackedEmailStartRef = useRef(false);
  const hasTrackedEmailEnteredRef = useRef(false);

  function trackEmailInputProgress(nextValue: string) {
    if (nextValue.trim().length > 0 && !hasTrackedEmailStartRef.current) {
      hasTrackedEmailStartRef.current = true;
      captureClientEvent("waitlist_email_started", { source: "hero" });
    }

    if (
      !hasTrackedEmailEnteredRef.current &&
      emailSchema.safeParse(nextValue).success
    ) {
      hasTrackedEmailEnteredRef.current = true;
      captureClientEvent("waitlist_email_entered", { source: "hero" });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = emailSchema.safeParse(email);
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
      return;
    }

    trackEmailInputProgress(parsed.data);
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

      const data = (await response.json()) as {
        ok?: boolean;
        alreadyJoined?: boolean;
        message?: string;
        error?: string;
      };

      if (!response.ok || !data.ok) {
        captureClientEvent("waitlist_submission_failed", {
          source: "hero",
          reason: "api_error",
          status: response.status,
        });
        setState({
          status: "error",
          message:
            data.error ?? "Could not save your email right now. Try again.",
        });
        return;
      }

      setEmail("");
      setState({
        status: "success",
        alreadyJoined: Boolean(data.alreadyJoined),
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
    }
  }

  const isSubmitting = state.status === "submitting";

  return (
    <div className={cn("w-full max-w-[448px]", className)}>
      <AnimatePresence mode="wait" initial={false}>
        {state.status === "success" ? (
          <motion.div
            key="success"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="flex items-center justify-center gap-2.5 rounded-full border border-brand-rose/25 bg-brand-soft px-5 py-3 shadow-[0_14px_34px_-14px_rgba(244,63,94,0.28)]"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-coral to-brand-rose text-white">
              <Check className="size-3" strokeWidth={2.5} />
            </span>
            <p className="text-sm font-medium text-ink">{state.message}</p>
          </motion.div>
        ) : (
          <motion.form
            key="form"
            onSubmit={handleSubmit}
            noValidate
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-2"
          >
            <div className="flex flex-col gap-2 rounded-[26px] border border-rule bg-surface p-1.5 shadow-[0_16px_40px_-14px_rgba(22,17,29,0.14),0_2px_6px_rgba(22,17,29,0.04)] transition-all duration-200 focus-within:border-brand-rose/45 focus-within:shadow-[0_18px_44px_-14px_rgba(244,63,94,0.22),0_0_0_3px_rgba(244,63,94,0.1)] sm:flex-row sm:items-center sm:rounded-full">
              <Input
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                maxLength={254}
                placeholder="Enter your email"
                aria-label="Email address"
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
                className="h-11 flex-1 border-0 bg-transparent pl-5 pr-3 text-[15px] text-ink shadow-none ring-0 [--field-placeholder:#847A92] placeholder:!text-[#847A92] focus:ring-0"
              />

              <motion.div
                whileHover={{ scale: isSubmitting ? 1 : 1.02 }}
                whileTap={{ scale: isSubmitting ? 1 : 0.97 }}
                transition={{ type: "spring", stiffness: 460, damping: 28 }}
                className="shrink-0"
              >
                <Button
                  type="submit"
                  isDisabled={isSubmitting}
                  className="h-11 w-full rounded-full bg-gradient-to-r from-[#FF6B3D] via-[#F43F5E] to-[#E11D48] px-6 text-sm font-semibold text-white shadow-[0_8px_22px_-6px_rgba(244,63,94,0.62)] transition-all hover:brightness-105 sm:w-auto"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Joining
                    </>
                  ) : (
                    "Join waitlist"
                  )}
                </Button>
              </motion.div>
            </div>

            <div className="min-h-5">
              <AnimatePresence mode="wait">
                {state.status === "error" ? (
                  <motion.p
                    key="error"
                    role="alert"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="text-center text-xs font-medium text-danger-ink"
                  >
                    {state.message}
                  </motion.p>
                ) : (
                  <motion.p
                    key="hint"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="text-center text-xs text-ink-muted"
                  >
                    Early access invites go out weekly.
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}
