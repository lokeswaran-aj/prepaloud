import type { ParsedJob } from "@/lib/job-schema";
import type { ParsedResume } from "@/lib/resume-schema";
import type { AgendaTopic, InterviewAgenda } from "@/lib/session-schema";

const MAX_CORE_TOPICS = 3;
const MAX_VOCABULARY_TERMS = 100;

function slugifyTopicId(title: string, index: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug ? `topic-${index + 1}-${slug}` : `topic-${index + 1}`;
}

function cleanUnique(values: Array<string | null | undefined>, limit: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of values) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= limit) break;
  }

  return result;
}

function selectCoreTopicTitles(params: {
  parsedJob: ParsedJob | null;
  parsedResume: ParsedResume | null;
  jobTitle: string;
}): string[] {
  const { parsedJob, parsedResume, jobTitle } = params;

  const fromScreening = cleanUnique(parsedJob?.screeningTopics ?? [], MAX_CORE_TOPICS);
  if (fromScreening.length >= 2) {
    return fromScreening;
  }

  const candidates: string[] = [...fromScreening];
  const skills = cleanUnique(parsedJob?.mustHaveSkills ?? [], 6);
  if (skills.length > 0 && candidates.length < MAX_CORE_TOPICS) {
    candidates.push(`Core technical depth (${skills.slice(0, 3).join(", ")})`);
  }

  const projects = cleanUnique(
    [
      ...(parsedResume?.projects.map((p) => p.name) ?? []),
      ...(parsedResume?.experience.map((e) => `${e.role} at ${e.company}`) ?? []),
    ],
    2,
  );
  if (projects.length > 0 && candidates.length < MAX_CORE_TOPICS) {
    candidates.push(`Recent project ownership (${projects[0]})`);
  }

  const fallbacks = [
    `${jobTitle} architecture & trade-offs`,
    "Debugging, testing & production reliability",
    "Collaboration & engineering impact",
  ];
  for (const fallback of fallbacks) {
    if (candidates.length >= MAX_CORE_TOPICS) break;
    candidates.push(fallback);
  }

  return candidates.slice(0, MAX_CORE_TOPICS);
}

/**
 * Deterministically builds a balanced time-boxed interview agenda summing exactly
 * to `targetDurationSec` (default 600s = 10 minutes) with zero LLM wait time.
 */
export function buildInterviewAgenda(params: {
  parsedResume: ParsedResume | null;
  parsedJob: ParsedJob | null;
  jobTitle: string;
  jobCompany: string | null;
  targetDurationSec: number;
}): InterviewAgenda {
  const { parsedResume, parsedJob, jobTitle, jobCompany, targetDurationSec } =
    params;

  const introDurationSec = Math.max(30, Math.round(targetDurationSec * 0.1));
  const wrapUpDurationSec = Math.max(45, Math.round(targetDurationSec * 0.15));
  const coreBudgetSec = Math.max(
    60,
    targetDurationSec - introDurationSec - wrapUpDurationSec,
  );

  const coreTitles = selectCoreTopicTitles({
    parsedJob,
    parsedResume,
    jobTitle,
  });
  const baseTopicSec = Math.floor(coreBudgetSec / coreTitles.length);
  const remainderSec = coreBudgetSec - baseTopicSec * coreTitles.length;

  const mustHaves = cleanUnique(parsedJob?.mustHaveSkills ?? [], 8);
  const responsibilities = cleanUnique(parsedJob?.responsibilities ?? [], 6);
  const experienceAnchors = cleanUnique(
    (parsedResume?.experience ?? []).map((e) => {
      const roleAtCompany = [e.role, e.company].filter(Boolean).join(" at ");
      return roleAtCompany || null;
    }),
    3,
  );
  const projectAnchors = cleanUnique(
    (parsedResume?.projects ?? []).map((p) => p.name),
    3,
  );
  // Prioritize latest work experience ahead of side projects so questions stay grounded
  // in the candidate's current role and real production systems.
  const resumeHighlights = cleanUnique(
    [...experienceAnchors, ...projectAnchors],
    5,
  );
  const latestRole = parsedResume?.experience?.[0] ?? null;
  const latestCompany = latestRole?.company?.trim() || null;

  const roleLabel = jobCompany ? `${jobTitle} at ${jobCompany}` : jobTitle;
  const openingQuestion = latestCompany
    ? `Could you give me a quick overview of what you're building at ${latestCompany} and what draws you to this ${jobTitle} role?`
    : `Could you give me a quick overview of your background and what draws you to this ${jobTitle} role?`;

  const introTopic: AgendaTopic = {
    id: "intro",
    title: "Intro & background",
    kind: "intro",
    durationSec: introDurationSec,
    focusAreas: cleanUnique(
      [
        resumeHighlights[0] ? `Latest experience: ${resumeHighlights[0]}` : null,
        `Confirm fit and motivation for ${roleLabel}`,
      ],
      2,
    ),
    guidingQuestions: [openingQuestion],
  };

  const coreTopics: AgendaTopic[] = coreTitles.map((title, idx) => {
    const durationSec = baseTopicSec + (idx === 0 ? remainderSec : 0);
    const sliceStart = Math.floor((idx * mustHaves.length) / coreTitles.length);
    const sliceEnd = Math.max(
      sliceStart + 1,
      Math.floor(((idx + 1) * mustHaves.length) / coreTitles.length),
    );
    const topicSkills = mustHaves.slice(sliceStart, sliceEnd);
    const resp = responsibilities[idx];
    const resumeAnchor =
      resumeHighlights.length > 0
        ? resumeHighlights[idx % resumeHighlights.length]
        : null;

    // Put the concrete resume anchor FIRST so it is never truncated by the 3-item cap.
    const focusAreas = cleanUnique(
      [
        resumeAnchor ? `Anchor to resume: ${resumeAnchor}` : null,
        ...topicSkills.slice(0, 2).map((s) => `Practical depth with ${s}`),
        resp ? `Role expectation: ${resp}` : null,
      ],
      3,
    );

    const guidingQuestion = resumeAnchor
      ? `Ask specifically about their work on ${resumeAnchor} as it relates to ${title}, probing architecture trade-offs and measurable impact.`
      : `Dig into a concrete example from their resume related to ${title}, probing trade-offs and measurable impact.`;

    return {
      id: slugifyTopicId(title, idx),
      title,
      kind: "topic",
      durationSec,
      focusAreas,
      guidingQuestions: [guidingQuestion],
    };
  });

  const wrapUpTopic: AgendaTopic = {
    id: "wrap-up",
    title: "Wrap-up & closing",
    kind: "wrap_up",
    durationSec: wrapUpDurationSec,
    focusAreas: [
      "Invite one brief question from the candidate about the role or team",
      "Close warmly once their question is answered",
    ],
    guidingQuestions: [
      `What is one quick question you have for me about the ${jobTitle} role or team?`,
    ],
  };

  return {
    totalDurationSec: targetDurationSec,
    topics: [introTopic, ...coreTopics, wrapUpTopic],
  };
}

/**
 * Extracts domain-specific terms from the candidate's resume and target JD
 * to bias `GeminiSTT(custom_vocabulary=...)` for accurate technical transcription.
 */
export function buildCustomVocabulary(params: {
  parsedResume: ParsedResume | null;
  parsedJob: ParsedJob | null;
  jobCompany: string | null;
}): string[] {
  const { parsedResume, parsedJob, jobCompany } = params;

  const rawTerms: Array<string | null | undefined> = [
    "PrepAloud",
    jobCompany,
    parsedJob?.company,
    ...(parsedJob?.mustHaveSkills ?? []),
    ...(parsedJob?.niceToHaveSkills ?? []),
    parsedResume?.name,
    ...(parsedResume?.skills ?? []),
    ...(parsedResume?.experience.map((e) => e.company) ?? []),
    ...(parsedResume?.projects.map((p) => p.name) ?? []),
    ...(parsedResume?.projects.flatMap((p) => p.technologies) ?? []),
  ];

  return cleanUnique(
    rawTerms.filter((t) => {
      const len = t?.trim().length ?? 0;
      return len >= 2 && len <= 48;
    }),
    MAX_VOCABULARY_TERMS,
  );
}
