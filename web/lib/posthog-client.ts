import posthog from "posthog-js";

export const POSTHOG_DISTINCT_ID_HEADER = "X-POSTHOG-DISTINCT-ID";
export const POSTHOG_SESSION_ID_HEADER = "X-POSTHOG-SESSION-ID";

let isPostHogInitialized = false;

function isConfiguredValue(value: string | undefined): value is string {
  if (!value) {
    return false;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }

  if (
    (trimmed.startsWith("<") && trimmed.endsWith(">")) ||
    trimmed.toLowerCase().includes("your_posthog")
  ) {
    return false;
  }

  return true;
}

function reportMissingEnvInDev(varName: string): void {
  if (process.env.NODE_ENV !== "development") {
    return;
  }

  console.error(
    new Error(
      `${varName} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${varName} is configured`,
    ),
  );
}

export function initPostHogClient(): void {
  if (typeof window === "undefined" || isPostHogInitialized) {
    return;
  }

  const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const apiHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;

  const hasToken = isConfiguredValue(projectToken);
  const hasHost = isConfiguredValue(apiHost);

  if (!hasToken) {
    reportMissingEnvInDev("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN");
  }

  if (!hasHost) {
    reportMissingEnvInDev("NEXT_PUBLIC_POSTHOG_HOST");
  }

  if (!hasToken || !hasHost) {
    return;
  }

  try {
    posthog.init(projectToken.trim(), {
      api_host: apiHost.trim(),
      defaults: "2026-08-30",
      capture_performance: { web_vitals: true },
      capture_exceptions: true,
    });
    isPostHogInitialized = true;
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      console.error("Failed to initialize PostHog client", error);
    }
  }
}

export function captureClientEvent(
  event: string,
  properties?: Record<string, unknown>,
): void {
  if (!isPostHogInitialized) {
    return;
  }

  try {
    posthog.capture(event, properties);
  } catch {
    // Analytics capture must never interrupt user flows.
  }
}

export function captureClientException(
  error: unknown,
  properties?: Record<string, unknown>,
): void {
  if (!isPostHogInitialized) {
    return;
  }

  try {
    posthog.captureException(error, properties);
  } catch {
    // Exception tracking must never interrupt user flows.
  }
}

export function getPostHogTracingHeaders(): Record<string, string> {
  if (!isPostHogInitialized) {
    return {};
  }

  try {
    const headers: Record<string, string> = {};
    const distinctId = posthog.get_distinct_id();
    const sessionId = posthog.get_session_id();

    if (distinctId) {
      headers[POSTHOG_DISTINCT_ID_HEADER] = distinctId;
    }

    if (sessionId) {
      headers[POSTHOG_SESSION_ID_HEADER] = sessionId;
    }

    return headers;
  } catch {
    return {};
  }
}
