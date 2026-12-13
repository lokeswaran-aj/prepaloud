import { Suspense } from "react";
import type { Metadata } from "next";
import { ArrowLeft, CheckCircle2, AlertCircle } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import {
  LoginStudioMobileStrip,
  LoginStudioPanel,
} from "@/components/auth/login-studio-panel";
import { PrepAloudLogo } from "@/components/logo";
import { getServerSession } from "@/lib/auth-session";

export const metadata: Metadata = {
  title: "Sign in",
  robots: {
    index: false,
    follow: false,
  },
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function sanitizeNextPath(next?: string): string {
  if (!next || next.includes("\\") || next.startsWith("//")) {
    return "/app";
  }
  if (next === "/app" || next.startsWith("/app/") || next.startsWith("/app?")) {
    return next;
  }
  return "/app";
}

type LoginFeedback =
  | { kind: "waitlisted"; title: string; body: string }
  | { kind: "error"; title: string; body: string }
  | null;

function getLoginFeedback(errorCode?: string): LoginFeedback {
  if (!errorCode) return null;

  if (errorCode === "unable_to_create_user") {
    return {
      kind: "waitlisted",
      title: "You're on the waitlist",
      body: "PrepAloud is currently invite-only. We saved your Google email and will notify you as soon as early access opens.",
    };
  }

  if (errorCode === "access_denied") {
    return {
      kind: "error",
      title: "Google sign-in was cancelled",
      body: "No changes were made. Select Continue with Google whenever you want to try again.",
    };
  }

  return {
    kind: "error",
    title: "Google sign-in didn't finish",
    body: "The authentication callback returned an error. Try signing in again.",
  };
}

interface LoginFormPaneProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function LoginFormPane({ searchParams }: LoginFormPaneProps) {
  const params = await searchParams;
  const callbackURL = sanitizeNextPath(firstParam(params.next));

  const session = await getServerSession();
  if (session) {
    redirect(callbackURL);
  }

  const feedback = getLoginFeedback(firstParam(params.error));
  const isWaitlisted = feedback?.kind === "waitlisted";

  return (
    <div className="w-full max-w-[380px]">
      <LoginStudioMobileStrip />

      {isWaitlisted ? (
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-medium text-signal-ink dark:text-signal-bright">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>Spot reserved</span>
          </div>

          <h1 className="mt-3 text-[clamp(1.85rem,3vw,2.25rem)] font-semibold leading-[1.12] tracking-[-0.03em] text-ink">
            {feedback.title}
          </h1>

          <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            {feedback.body}
          </p>

          <div className="mt-8">
            <GoogleSignInButton
              callbackURL={callbackURL}
              label="Try another Google account"
            />
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-rule pt-5 text-xs text-ink-muted">
            <span>Have an invite on another email?</span>
            <Link
              href="/"
              className="inline-flex items-center gap-1 font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
            >
              <span>Homepage</span>
            </Link>
          </div>
        </div>
      ) : (
        <div>
          <h1 className="text-[clamp(1.85rem,3vw,2.35rem)] font-semibold leading-[1.1] tracking-[-0.03em] text-ink">
            Sign in to PrepAloud
          </h1>

          <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            Use your invited Google account to enter the interview studio.
          </p>

          {feedback?.kind === "error" ? (
            <div
              role="alert"
              className="mt-6 flex items-start gap-2.5 rounded-xl border border-danger-ink/25 bg-surface px-4 py-3 text-left"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0 text-danger-ink"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-medium text-ink">{feedback.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                  {feedback.body}
                </p>
              </div>
            </div>
          ) : null}

          <div className="mt-8">
            <GoogleSignInButton callbackURL={callbackURL} />
          </div>

          <p className="mt-6 border-t border-rule pt-5 text-xs leading-relaxed text-ink-muted">
            Not invited yet? Signing in with Google automatically reserves your
            spot on the waitlist, or{" "}
            <Link
              href="/"
              className="font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
            >
              join from the homepage
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  );
}

function LoginFormSkeleton() {
  return (
    <div className="w-full max-w-[380px] space-y-4">
      <div className="h-9 w-56 animate-pulse rounded-lg bg-rule/60" />
      <div className="h-5 w-72 animate-pulse rounded-md bg-rule/45" />
      <div className="mt-8 h-12 w-full animate-pulse rounded-full bg-rule/55" />
    </div>
  );
}

export default function SignInPage(props: PageProps<"/sign-in">) {
  return (
    <div className="grid min-h-svh w-full overflow-x-clip bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
      {/* Left architectural auth column */}
      <div className="flex min-h-svh flex-col justify-between px-6 py-6 sm:px-10 sm:py-8 lg:px-14 lg:py-10">
        <header className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex min-h-10 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
          >
            <PrepAloudLogo markClassName="size-[26px]" />
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Back to site</span>
          </Link>
        </header>

        <main className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-10">
          <Suspense fallback={<LoginFormSkeleton />}>
            <LoginFormPane searchParams={props.searchParams} />
          </Suspense>
        </main>

        <footer className="flex items-center justify-between text-xs text-ink-muted">
          <span>Invite-only early access</span>
        </footer>
      </div>

      {/* Right dark acoustic studio showcase */}
      <div className="hidden p-4 pl-0 lg:block xl:p-5 xl:pl-0">
        <LoginStudioPanel />
      </div>
    </div>
  );
}
