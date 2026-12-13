import { z } from "zod";

export const resumeExperienceSchema = z.object({
  company: z.string(),
  role: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  location: z.string().nullable(),
  highlights: z.array(z.string()),
});

export const resumeProjectSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  technologies: z.array(z.string()),
  highlights: z.array(z.string()),
});

export const resumeEducationSchema = z.object({
  institution: z.string(),
  degree: z.string().nullable(),
  field: z.string().nullable(),
  graduationDate: z.string().nullable(),
});

export const resumeOtherDetailSchema = z.object({
  label: z.string(),
  value: z.string(),
});

export const parsedResumeSchema = z.object({
  name: z.string().nullable(),
  summary: z.string().nullable(),
  experience: z.array(resumeExperienceSchema),
  projects: z.array(resumeProjectSchema),
  achievements: z.array(z.string()),
  skills: z.array(z.string()),
  education: z.array(resumeEducationSchema),
  otherDetails: z.array(resumeOtherDetailSchema),
});

export type ParsedResume = z.infer<typeof parsedResumeSchema>;

export const MAX_RESUME_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_RESUME_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;

export type AllowedResumeMimeType = (typeof ALLOWED_RESUME_MIME_TYPES)[number];

export interface ResumeListItem {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  isDefault: boolean;
  parseStatus: "processing" | "ready" | "failed";
  parseError: string | null;
  parsedData: ParsedResume | null;
  createdAt: string;
  updatedAt: string;
}
