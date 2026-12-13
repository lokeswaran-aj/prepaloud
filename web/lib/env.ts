import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required. Copy web/.env.example to web/.env.local."),
});

const authEnvSchema = z.object({
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters."),
  BETTER_AUTH_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.url().optional(),
  ),
  GOOGLE_CLIENT_ID: z
    .string()
    .min(1, "GOOGLE_CLIENT_ID is required for Google sign-in."),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .min(1, "GOOGLE_CLIENT_SECRET is required for Google sign-in."),
  AUTH_OPEN_SIGNUP: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === "true"),
});

const defaultAppUrl =
  process.env.NODE_ENV === "production"
    ? "https://prepaloud.com"
    : "http://localhost:3000";

const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.url().default(defaultAppUrl),
  ),
});

export function getServerEnv() {
  return serverEnvSchema.parse({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
  });
}

export function getAuthEnv() {
  const parsed = authEnvSchema.parse({
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    AUTH_OPEN_SIGNUP: process.env.AUTH_OPEN_SIGNUP,
  });

  return {
    ...parsed,
    BETTER_AUTH_URL: parsed.BETTER_AUTH_URL ?? clientEnv.NEXT_PUBLIC_APP_URL,
  };
}

export const clientEnv = clientEnvSchema.parse({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
});

const storageEnvSchema = z.object({
  GCS_BUCKET_NAME: z
    .string()
    .trim()
    .min(1)
    .default(
      process.env.NODE_ENV === "production" ? "" : "prepaloud-media-local",
    ),
  STORAGE_EMULATOR_HOST: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.url().optional(),
  ),
});

export function getStorageEnv() {
  const parsed = storageEnvSchema.parse({
    GCS_BUCKET_NAME: process.env.GCS_BUCKET_NAME,
    STORAGE_EMULATOR_HOST: process.env.STORAGE_EMULATOR_HOST,
  });

  if (!parsed.GCS_BUCKET_NAME) {
    throw new Error("GCS_BUCKET_NAME is required in production.");
  }

  return parsed;
}

const geminiEnvSchema = z.object({
  GEMINI_API_KEY: z
    .string()
    .trim()
    .min(1, "GEMINI_API_KEY is required for structured AI extraction."),
  GEMINI_RESUME_MODEL: z
    .string()
    .trim()
    .min(1)
    .default("gemini-3.8-flash"),
});

export function getGeminiEnv() {
  return geminiEnvSchema.parse({
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_RESUME_MODEL: process.env.GEMINI_RESUME_MODEL || undefined,
  });
}

const firecrawlEnvSchema = z.object({
  FIRECRAWL_API_KEY: z
    .string()
    .trim()
    .min(1, "FIRECRAWL_API_KEY is required to import job posting URLs."),
});

export function getFirecrawlEnv() {
  return firecrawlEnvSchema.parse({
    FIRECRAWL_API_KEY: process.env.FIRECRAWL_API_KEY,
  });
}
