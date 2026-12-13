import { PostHog } from "posthog-node";
import { logger } from "@/lib/logger";

const DISTINCT_ID_HEADER = "x-posthog-distinct-id";
const SESSION_ID_HEADER = "x-posthog-session-id";
const MAX_HEADER_ID_LENGTH = 200;

let serverClient: PostHog | null = null;
let hasWarnedMissingConfig = false;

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

function warnMissingEnvOutsideProd(varName: string): void {
  if (process.env.NODE_ENV === "production") {
    return;
  }

  logger.warn(
    `${varName} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${varName} is configured`,
    { event: "posthog.missing_config", variable: varName },
  );
}

export function getPostHogServer(): PostHog | null {
  if (serverClient) {
    return serverClient;
  }

  const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const apiHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;

  const hasToken = isConfiguredValue(projectToken);
  const hasHost = isConfiguredValue(apiHost);

  if (!hasToken || !hasHost) {
    if (!hasWarnedMissingConfig) {
      hasWarnedMissingConfig = true;
      if (!hasToken) {
        warnMissingEnvOutsideProd("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN");
      }
      if (!hasHost) {
        warnMissingEnvOutsideProd("NEXT_PUBLIC_POSTHOG_HOST");
      }
    }
    return null;
  }

  serverClient = new PostHog(projectToken.trim(), {
    host: apiHost.trim(),
  });

  return serverClient;
}

type HeaderBag =
  | Headers
  | Record<string, string | string[] | undefined>;

function readHeader(headers: HeaderBag, name: string): string | undefined {
  let raw: string | string[] | null | undefined;

  if (typeof (headers as Headers).get === "function") {
    raw = (headers as Headers).get(name);
  } else {
    const record = headers as Record<string, string | string[] | undefined>;
    raw = record[name] ?? record[name.toLowerCase()];
  }

  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_HEADER_ID_LENGTH) {
    return undefined;
  }

  return trimmed;
}

export function extractPostHogRequestContext(headers: HeaderBag): {
  distinctId?: string;
  sessionId?: string;
} {
  return {
    distinctId: readHeader(headers, DISTINCT_ID_HEADER),
    sessionId: readHeader(headers, SESSION_ID_HEADER),
  };
}

export function captureServerEvent(params: {
  distinctId: string;
  event: string;
  properties?: Record<string, unknown>;
  sessionId?: string;
  processPersonProfile?: boolean;
}): void {
  const client = getPostHogServer();
  if (!client || client.isDisabled) {
    return;
  }

  try {
    client.capture({
      distinctId: params.distinctId,
      event: params.event,
      properties: {
        ...params.properties,
        ...(params.sessionId ? { $session_id: params.sessionId } : {}),
      },
      options: {
        process_person_profile: params.processPersonProfile ?? false,
      },
    });
  } catch (error) {
    logger.warn("Failed to queue PostHog server event", {
      event: "posthog.capture_failed",
      trackedEvent: params.event,
      error,
    });
  }
}

export function captureServerException(
  error: unknown,
  params?: {
    distinctId?: string;
    sessionId?: string;
    properties?: Record<string, unknown>;
  },
): void {
  const client = getPostHogServer();
  if (!client || client.isDisabled) {
    return;
  }

  try {
    client.captureException(error, {
      ...(params?.distinctId ? { distinctId: params.distinctId } : {}),
      properties: {
        ...params?.properties,
        ...(params?.sessionId ? { $session_id: params.sessionId } : {}),
      },
    });
  } catch (captureError) {
    logger.warn("Failed to queue PostHog server exception", {
      event: "posthog.capture_exception_failed",
      error: captureError,
    });
  }
}

export async function flushPostHogServer(timeoutMs = 2000): Promise<void> {
  if (!serverClient || serverClient.isDisabled) {
    return;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      serverClient.flush(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch (error) {
    logger.warn("Failed to flush PostHog server events", {
      event: "posthog.flush_failed",
      error,
    });
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
