"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";

interface GoogleSignInButtonProps {
  callbackURL?: string;
  label?: string;
}

function GoogleMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-[18px] shrink-0"
    >
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function GoogleSignInButton({
  callbackURL = "/app",
  label = "Continue with Google",
}: GoogleSignInButtonProps) {
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setIsPending(true);
    setErrorMessage(null);

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL,
        errorCallbackURL: "/sign-in",
      });

      if (result?.error) {
        setErrorMessage(
          result.error.message ||
            "Could not start Google sign-in. Please try again.",
        );
        setIsPending(false);
      }
    } catch {
      setErrorMessage("Could not connect to Google sign-in. Please try again.");
      setIsPending(false);
    }
  }

  return (
    <div className="w-full space-y-2.5">
      {/* Official Google Identity Services button styling (light & dark themes) */}
      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={isPending}
        className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-3 rounded-full border border-[#747775] bg-[#ffffff] px-5 text-[14px] font-medium leading-none tracking-[0.01em] text-[#1f1f1f] shadow-[0_1px_2px_rgba(0,0,0,0.06)] transition-[background-color,box-shadow,opacity] duration-150 hover:bg-[#f8f9fa] hover:shadow-[0_1px_3px_rgba(0,0,0,0.12)] active:bg-[#f1f3f4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4285F4] disabled:cursor-not-allowed disabled:opacity-65 dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f2022] dark:active:bg-[#28292c]"
      >
        {isPending ? (
          <Loader2
            className="size-[18px] shrink-0 animate-spin text-[#5f6368] dark:text-[#c4c7c5]"
            aria-hidden="true"
          />
        ) : (
          <GoogleMark />
        )}
        <span>{isPending ? "Redirecting to Google…" : label}</span>
      </button>

      {errorMessage ? (
        <p role="alert" className="text-xs text-danger-ink">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
