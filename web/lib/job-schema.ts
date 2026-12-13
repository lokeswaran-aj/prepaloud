import { z } from "zod";

export const parsedJobSchema = z.object({
  company: z.string().nullable().default(null),
  title: z.string().min(1),
  location: z.string().nullable().default(null),
  seniority: z.string().nullable().default(null),
  employmentType: z.string().nullable().default(null),
  compensation: z.string().nullable().default(null),
  summary: z.string().nullable().default(null),
  responsibilities: z.array(z.string()).default([]),
  mustHaveSkills: z.array(z.string()).default([]),
  niceToHaveSkills: z.array(z.string()).default([]),
  screeningTopics: z.array(z.string()).default([]),
});

export type ParsedJob = z.infer<typeof parsedJobSchema>;

export const JOB_SOURCE_TYPES = ["url", "manual"] as const;
export type JobSourceType = (typeof JOB_SOURCE_TYPES)[number];

export const JOB_PARSE_STATUSES = ["processing", "ready", "failed"] as const;
export type JobParseStatus = (typeof JOB_PARSE_STATUSES)[number];

export const MIN_JOB_TEXT_CHARS = 40;
export const MAX_JOB_TEXT_CHARS = 50_000;
export const MAX_JOB_URL_CHARS = 2_048;

const UNSUPPORTED_JOB_PORTALS: ReadonlyArray<{ suffix: string; name: string }> =
  [{ suffix: "linkedin.com", name: "LinkedIn" }];

export function getUnsupportedJobPortal(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const hostname = new URL(normalized).hostname.toLowerCase();
    const match = UNSUPPORTED_JOB_PORTALS.find(
      (portal) =>
        hostname === portal.suffix || hostname.endsWith(`.${portal.suffix}`),
    );
    return match ? match.name : null;
  } catch {
    return null;
  }
}

export function getUnsupportedPortalMessage(portalName: string): string {
  return `${portalName} is not supported. You have to copy-paste the job description.`;
}

export const createJobSchema = z.discriminatedUnion("sourceType", [
  z.object({
    sourceType: z.literal("url"),
    url: z
      .string()
      .trim()
      .min(1, "Enter a job posting URL.")
      .max(MAX_JOB_URL_CHARS, "Job URL is too long."),
  }),
  z.object({
    sourceType: z.literal("manual"),
    title: z.string().trim().max(200).optional(),
    company: z.string().trim().max(150).optional(),
    rawText: z
      .string()
      .trim()
      .min(
        MIN_JOB_TEXT_CHARS,
        "Paste at least a few sentences of the job description.",
      )
      .max(
        MAX_JOB_TEXT_CHARS,
        "Job description is too long. Trim it to 50,000 characters or fewer.",
      ),
  }),
]);

export const updateJobSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    company: z.string().trim().max(150).nullable().optional(),
    location: z.string().trim().max(150).nullable().optional(),
  })
  .refine(
    (v) =>
      v.title !== undefined ||
      v.company !== undefined ||
      v.location !== undefined,
    { message: "Provide at least one field to update." },
  );

export interface JobListItem {
  id: string;
  sourceType: JobSourceType;
  sourceUrl: string | null;
  title: string;
  company: string | null;
  location: string | null;
  parseStatus: JobParseStatus;
  parseError: string | null;
  parsedData: ParsedJob | null;
  createdAt: string;
  updatedAt: string;
}
