"use client";

import type { JobListItem } from "@/lib/job-schema";
import {
  revalidateLiveResource,
  useLiveResource,
} from "@/lib/live-resource";
import type { ResumeListItem } from "@/lib/resume-schema";

export const RESUMES_RESOURCE_KEY = "/api/resumes";
export const JOBS_RESOURCE_KEY = "/api/jobs";

export function extractResumes(payload: unknown): ResumeListItem[] | null {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "resumes" in payload &&
    Array.isArray((payload as { resumes: unknown }).resumes)
  ) {
    return (payload as { resumes: ResumeListItem[] }).resumes;
  }
  return null;
}

export function extractJobs(payload: unknown): JobListItem[] | null {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "jobs" in payload &&
    Array.isArray((payload as { jobs: unknown }).jobs)
  ) {
    return (payload as { jobs: JobListItem[] }).jobs;
  }
  return null;
}

export function useLiveResumes(initialResumes: ResumeListItem[]) {
  return useLiveResource<ResumeListItem[]>({
    key: RESUMES_RESOURCE_KEY,
    initialData: initialResumes,
    extract: extractResumes,
    shouldPoll: (items) => items.some((r) => r.parseStatus === "processing"),
  });
}

export function useLiveJobs(initialJobs: JobListItem[]) {
  return useLiveResource<JobListItem[]>({
    key: JOBS_RESOURCE_KEY,
    initialData: initialJobs,
    extract: extractJobs,
    shouldPoll: (items) => items.some((j) => j.parseStatus === "processing"),
  });
}

export function revalidateResumes() {
  return revalidateLiveResource(RESUMES_RESOURCE_KEY, extractResumes, {
    force: true,
  });
}

export function revalidateJobs() {
  return revalidateLiveResource(JOBS_RESOURCE_KEY, extractJobs, {
    force: true,
  });
}
