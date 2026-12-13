import { z } from "zod";
import { getFirecrawlEnv } from "@/lib/env";
import {
  getUnsupportedJobPortal,
  getUnsupportedPortalMessage,
} from "@/lib/job-schema";

const FIRECRAWL_SCRAPE_ENDPOINT = "https://api.firecrawl.dev/v2/scrape";
const FIRECRAWL_REQUEST_TIMEOUT_MS = 30_000;
const MIN_SCRAPED_MARKDOWN_CHARS = 80;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "0.0.0.0",
  "::1",
  "[::1]",
  "metadata.google.internal",
  "metadata",
]);

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTNAMES.has(lower)) return true;
  if (lower.endsWith(".local") || lower.endsWith(".internal")) return true;

  // Reject private / loopback / link-local IPv4 literals
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  // Reject IPv6 link-local / unique local literals
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) {
    return true;
  }

  return false;
}

export class JobUrlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobUrlValidationError";
  }
}

export class FirecrawlScrapeError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable = false) {
    super(message);
    this.name = "FirecrawlScrapeError";
    this.retryable = retryable;
  }
}

export function validatePublicJobUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new JobUrlValidationError(
      "Enter a valid http:// or https:// job posting URL.",
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new JobUrlValidationError(
      "Only http:// and https:// job posting URLs are supported.",
    );
  }

  if (!parsed.hostname || !parsed.hostname.includes(".")) {
    throw new JobUrlValidationError(
      "Enter a full public job posting URL (for example, https://jobs.lever.co/company/role).",
    );
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new JobUrlValidationError(
      "Private or local network URLs cannot be imported.",
    );
  }

  const unsupportedPortal = getUnsupportedJobPortal(trimmed);
  if (unsupportedPortal) {
    throw new JobUrlValidationError(
      getUnsupportedPortalMessage(unsupportedPortal),
    );
  }

  return parsed;
}

export function deriveFallbackTitleFromUrl(url: URL): string {
  const host = url.hostname.replace(/^www\./, "");
  const segments = url.pathname
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  const last = segments[segments.length - 1];
  if (last && !/^[0-9a-f-]{8,}$/i.test(last) && !/^\d+$/.test(last)) {
    const cleaned = decodeURIComponent(last)
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned.length >= 4 && cleaned.length <= 80) {
      return `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}`;
    }
  }
  return `Job posting from ${host}`;
}

const firecrawlResponseSchema = z.object({
  success: z.boolean(),
  error: z.string().optional(),
  data: z
    .object({
      markdown: z.string().optional(),
      metadata: z
        .object({
          title: z.string().optional(),
          sourceURL: z.string().optional(),
          statusCode: z.number().optional(),
        })
        .passthrough()
        .optional(),
    })
    .optional(),
});

export interface ScrapedJobPage {
  markdown: string;
  pageTitle: string | null;
  sourceUrl: string;
}

export async function scrapeJobUrlWithFirecrawl(
  url: string,
  signal?: AbortSignal,
): Promise<ScrapedJobPage> {
  const { FIRECRAWL_API_KEY } = getFirecrawlEnv();

  const timeoutSignal = AbortSignal.timeout(FIRECRAWL_REQUEST_TIMEOUT_MS);
  const combinedSignal = signal
    ? AbortSignal.any([timeoutSignal, signal])
    : timeoutSignal;

  let response: Response;
  try {
    response = await fetch(FIRECRAWL_SCRAPE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FIRECRAWL_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url,
        formats: ["markdown"],
        onlyMainContent: true,
        timeout: 25_000,
      }),
      signal: combinedSignal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    throw new FirecrawlScrapeError(
      isTimeout
        ? "Timed out while loading the job posting. Try again or paste the description directly."
        : "Could not reach the page right now. Try again or paste the description directly.",
      true,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new FirecrawlScrapeError(
      "Could not read the job posting from that link. Paste the description directly instead.",
      response.status >= 500,
    );
  }

  const parsed = firecrawlResponseSchema.safeParse(body);

  if (!response.ok || !parsed.success || !parsed.data.success) {
    const upstreamError = parsed.success ? parsed.data.error : undefined;

    if (response.status === 401) {
      throw new FirecrawlScrapeError(
        "Job link import is temporarily unavailable. Paste the job description directly instead.",
        false,
      );
    }
    if (response.status === 403) {
      const unsupported =
        upstreamError?.toLowerCase().includes("do not support this site") ??
        false;
      throw new FirecrawlScrapeError(
        unsupported
          ? "This site blocks automated link imports. Copy the description and use \"Paste job description instead\"."
          : "This job posting is behind a login wall or access restriction. Paste the description directly instead.",
        false,
      );
    }
    if (response.status === 402) {
      throw new FirecrawlScrapeError(
        "Job link import quota reached. Paste the job description directly instead.",
        false,
      );
    }
    if (response.status === 429) {
      throw new FirecrawlScrapeError(
        "Too many job imports at once. Try again in a moment.",
        true,
      );
    }

    const retryable = response.status >= 500 || response.status === 408;
    throw new FirecrawlScrapeError(
      upstreamError && response.status < 500
        ? "Couldn't read that job link. It may be behind a login wall—paste the description directly instead."
        : "Could not fetch that job posting right now. Try again or paste the description directly.",
      retryable,
    );
  }

  const statusCode = parsed.data.data?.metadata?.statusCode;
  if (typeof statusCode === "number" && statusCode >= 400) {
    throw new FirecrawlScrapeError(
      statusCode === 401 || statusCode === 403
        ? "This job posting is behind a login wall or access restriction. Paste the description directly instead."
        : "That job link returned a page error. Check the URL or paste the description directly.",
      false,
    );
  }

  const markdown = (parsed.data.data?.markdown ?? "").trim();
  if (markdown.length < MIN_SCRAPED_MARKDOWN_CHARS) {
    throw new FirecrawlScrapeError(
      "This link didn't contain a readable job description (it may require sign-in). Paste the description directly instead.",
      false,
    );
  }

  return {
    markdown,
    pageTitle: parsed.data.data?.metadata?.title?.trim() || null,
    sourceUrl: parsed.data.data?.metadata?.sourceURL?.trim() || url,
  };
}
