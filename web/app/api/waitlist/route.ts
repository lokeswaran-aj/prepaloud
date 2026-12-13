import { after, NextResponse } from "next/server";
import { createRequestLogger } from "@/lib/logger";
import {
  captureServerEvent,
  captureServerException,
  extractPostHogRequestContext,
  flushPostHogServer,
} from "@/lib/posthog-server";
import { addToWaitlist, waitlistSubmissionSchema } from "@/lib/waitlist";

export async function POST(request: Request) {
  const startedAt = Date.now();
  const log = createRequestLogger(request);
  const posthogContext = extractPostHogRequestContext(request.headers);
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    log.warn("Invalid JSON payload on waitlist submission", {
      event: "waitlist.invalid_payload",
      status: 400,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400 },
    );
  }

  const parsed = waitlistSubmissionSchema.safeParse(body);

  if (!parsed.success) {
    const firstIssue =
      parsed.error.issues[0]?.message ?? "Please enter a valid email address.";
    log.warn("Waitlist submission failed validation", {
      event: "waitlist.validation_failed",
      status: 400,
      issueCount: parsed.error.issues.length,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ok: false, error: firstIssue }, { status: 400 });
  }

  const emailDomain = parsed.data.email.split("@")[1] ?? "unknown";

  try {
    const { alreadyJoined, record } = await addToWaitlist(parsed.data);
    const status = alreadyJoined ? 200 : 201;

    log.info(
      alreadyJoined
        ? "Duplicate waitlist submission received"
        : "Waitlist signup recorded",
      {
        event: alreadyJoined ? "waitlist.duplicate" : "waitlist.created",
        status,
        alreadyJoined,
        source: parsed.data.source,
        emailDomain,
        durationMs: Date.now() - startedAt,
      },
    );

    captureServerEvent({
      distinctId: posthogContext.distinctId ?? record.id,
      sessionId: posthogContext.sessionId,
      event: "waitlist_submitted",
      properties: {
        source: parsed.data.source,
        already_joined: alreadyJoined,
        email_domain: emailDomain,
      },
      processPersonProfile: false,
    });
    after(() => flushPostHogServer());

    return NextResponse.json(
      {
        ok: true,
        alreadyJoined,
        message: alreadyJoined
          ? "You're already on the waitlist. Your invite is on the way."
          : "You're on the waitlist. We'll email your invite soon.",
      },
      { status },
    );
  } catch (error) {
    log.error("Failed to save waitlist submission", {
      event: "waitlist.save_failed",
      status: 500,
      source: parsed.data.source,
      emailDomain,
      durationMs: Date.now() - startedAt,
      error,
    });
    captureServerException(error, {
      distinctId: posthogContext.distinctId,
      sessionId: posthogContext.sessionId,
      properties: {
        endpoint: "/api/waitlist",
        method: "POST",
        source: parsed.data.source,
        email_domain: emailDomain,
      },
    });
    after(() => flushPostHogServer());
    return NextResponse.json(
      {
        ok: false,
        error: "Could not save your email right now. Please try again shortly.",
      },
      { status: 500 },
    );
  }
}
