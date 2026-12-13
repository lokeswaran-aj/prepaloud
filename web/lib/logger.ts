/**
 * GCP Cloud Logging–compatible structured logger for the Next.js web server.
 *
 * In production (or when LOG_FORMAT=json), emits single-line JSON to stdout/stderr
 * using Cloud Logging's reserved fields (`severity`, `message`, `timestamp`,
 * `logging.googleapis.com/trace`, `logging.googleapis.com/spanId`,
 * `logging.googleapis.com/trace_sampled`) so Cloud Run parses entries into
 * filterable `jsonPayload` records grouped under each HTTP request.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

type GcpSeverity = "DEBUG" | "INFO" | "WARNING" | "ERROR";

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const LEVEL_TO_SEVERITY: Record<LogLevel, GcpSeverity> = {
  debug: "DEBUG",
  info: "INFO",
  warn: "WARNING",
  error: "ERROR",
};

export type LogContext = Record<string, unknown>;

type HeaderSource = Headers | Record<string, string | string[] | undefined>;

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
  child(bindings: LogContext): Logger;
}

interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  code?: string;
  detail?: string;
  constraint?: string;
  digest?: string;
  cause?: unknown;
}

function getConfiguredLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.toLowerCase();
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") {
    return raw;
  }
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

function shouldUseJsonFormat(): boolean {
  const format = process.env.LOG_FORMAT?.toLowerCase();
  if (format === "json") return true;
  if (format === "pretty") return false;
  return process.env.NODE_ENV === "production";
}

function readHeader(headers: HeaderSource, name: string): string | undefined {
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }

  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

/**
 * Extracts Google Cloud Run's `X-Cloud-Trace-Context` header
 * (`TRACE_ID/SPAN_ID;o=TRACE_TRUE`) into Cloud Logging trace correlation fields.
 */
export function extractCloudTraceContext(headers: HeaderSource): LogContext {
  const traceHeader = readHeader(headers, "x-cloud-trace-context");
  if (!traceHeader) {
    return {};
  }

  const match = /^([a-fA-F0-9]+)(?:\/([^;]+))?(?:;o=([01]))?/.exec(
    traceHeader.trim(),
  );
  if (!match) {
    return {};
  }

  const [, traceId, spanId, sampledFlag] = match;
  const projectId =
    process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCP_PROJECT;

  const fields: LogContext = {};
  if (traceId) {
    if (projectId) {
      fields["logging.googleapis.com/trace"] =
        `projects/${projectId}/traces/${traceId}`;
    } else {
      fields.traceId = traceId;
    }
  }
  if (spanId) {
    fields["logging.googleapis.com/spanId"] = spanId;
  }
  if (sampledFlag !== undefined) {
    fields["logging.googleapis.com/trace_sampled"] = sampledFlag === "1";
  }

  return fields;
}

export function serializeError(error: unknown, depth = 0): unknown {
  if (depth > 3) {
    return "[Max error depth exceeded]";
  }

  if (error instanceof Error) {
    const serialized: SerializedError = {
      name: error.name,
      message: error.message,
      ...(error.stack ? { stack: error.stack } : {}),
    };

    const extra = error as Error & {
      code?: unknown;
      detail?: unknown;
      constraint?: unknown;
      digest?: unknown;
      cause?: unknown;
    };

    if (typeof extra.code === "string") serialized.code = extra.code;
    if (typeof extra.detail === "string") serialized.detail = extra.detail;
    if (typeof extra.constraint === "string") {
      serialized.constraint = extra.constraint;
    }
    if (typeof extra.digest === "string") serialized.digest = extra.digest;
    if (extra.cause !== undefined) {
      serialized.cause = serializeError(extra.cause, depth + 1);
    }

    return serialized;
  }

  if (typeof error === "object" && error !== null) {
    return error;
  }

  return { message: String(error) };
}

function normalizeContext(context: LogContext): LogContext {
  const normalized: LogContext = {};
  for (const [key, value] of Object.entries(context)) {
    if (value === undefined) continue;
    if (value instanceof Error) {
      normalized[key] = serializeError(value);
    } else if (key === "error" || key === "err") {
      normalized[key] = serializeError(value);
    } else {
      normalized[key] = value;
    }
  }
  return normalized;
}

function safeJsonStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, currentValue: unknown) => {
    if (typeof currentValue === "bigint") {
      return currentValue.toString();
    }
    if (currentValue instanceof Error) {
      return serializeError(currentValue);
    }
    if (typeof currentValue === "object" && currentValue !== null) {
      if (seen.has(currentValue)) {
        return "[Circular]";
      }
      seen.add(currentValue);
    }
    return currentValue;
  });
}

function writeLog(
  level: LogLevel,
  message: string,
  bindings: LogContext,
  context?: LogContext,
): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[getConfiguredLevel()]) {
    return;
  }

  const severity = LEVEL_TO_SEVERITY[level];
  const merged = normalizeContext({ ...bindings, ...context });

  if (shouldUseJsonFormat()) {
    const entry = {
      severity,
      message,
      timestamp: new Date().toISOString(),
      service: "web",
      ...merged,
    };

    const line = safeJsonStringify(entry);
    if (level === "error") {
      console.error(line);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      console.log(line);
    }
    return;
  }

  const hasContext = Object.keys(merged).length > 0;
  const suffix = hasContext ? ` ${safeJsonStringify(merged)}` : "";
  const formatted = `[${severity}] ${message}${suffix}`;

  if (level === "error") {
    console.error(formatted);
  } else if (level === "warn") {
    console.warn(formatted);
  } else {
    console.log(formatted);
  }
}

function createLogger(bindings: LogContext = {}): Logger {
  return {
    debug(message, context) {
      writeLog("debug", message, bindings, context);
    },
    info(message, context) {
      writeLog("info", message, bindings, context);
    },
    warn(message, context) {
      writeLog("warn", message, bindings, context);
    },
    error(message, context) {
      writeLog("error", message, bindings, context);
    },
    child(extraBindings) {
      return createLogger({ ...bindings, ...extraBindings });
    },
  };
}

export const logger: Logger = createLogger();

export function createRequestLogger(
  request: Request,
  extraBindings?: LogContext,
): Logger {
  let path = "/";
  try {
    path = new URL(request.url).pathname;
  } catch {
    path = request.url;
  }

  return logger.child({
    method: request.method,
    path,
    ...extractCloudTraceContext(request.headers),
    ...extraBindings,
  });
}
