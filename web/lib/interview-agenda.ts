import type { ParsedJob } from "@/lib/job-schema";
import type { ParsedResume } from "@/lib/resume-schema";
import {
  DEFAULT_INTERVIEW_DIFFICULTY,
  DEFAULT_INTERVIEW_MODE,
  type AgendaTopic,
  type InterviewAgenda,
  type InterviewDifficulty,
  type InterviewMode,
} from "@/lib/session-schema";

const MAX_VOCABULARY_TERMS = 100;

function coreTopicCountForDuration(targetDurationSec: number): number {
  if (targetDurationSec <= 360) return 2;
  if (targetDurationSec <= 660) return 3;
  return 4;
}

function slugifyTopicId(title: string, index: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug ? `topic-${index + 1}-${slug}` : `topic-${index + 1}`;
}

function cleanUnique(
  values: Array<string | null | undefined>,
  limit: number,
): string[] {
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
  mode: InterviewMode;
  parsedJob: ParsedJob | null;
  parsedResume: ParsedResume | null;
  jobTitle: string;
  jobCompany: string | null;
  count: number;
}): string[] {
  const { mode, parsedJob, parsedResume, jobTitle, jobCompany, count } = params;
  const skills = cleanUnique(parsedJob?.mustHaveSkills ?? [], 6);
  const companySuffix = jobCompany ? ` for ${jobCompany}` : "";

  if (mode === "system_design") {
    return [
      `Requirements, scope & API contract${companySuffix}`,
      "High-level architecture & data modeling",
      "Scaling bottlenecks, caching & latency",
      "Failure modes, reliability & observability",
    ].slice(0, count);
  }

  if (mode === "behavioral") {
    return [
      "End-to-end ownership under ambiguity",
      "Technical disagreement & cross-team alignment",
      "High-stakes incident or setback recovery",
      "Mentoring, influence & measurable impact",
    ].slice(0, count);
  }

  if (mode === "technical") {
    const stackPair =
      skills.length >= 2
        ? `${skills[0]} & ${skills[1]}`
        : skills[0] || jobTitle;
    const secondarySkill = skills[2] || "APIs & data storage";
    return [
      `Core implementation depth (${stackPair})`,
      "Performance bottlenecks & debugging in production",
      `System internals, ${secondarySkill} & trade-offs`,
      "Testing strategy, edge cases & reliability",
    ].slice(0, count);
  }

  // Default: "screening"
  const fromScreening = cleanUnique(parsedJob?.screeningTopics ?? [], count);
  if (fromScreening.length >= count) {
    return fromScreening;
  }

  const candidates: string[] = [...fromScreening];
  if (skills.length > 0 && candidates.length < count) {
    candidates.push(`Core technical depth (${skills.slice(0, 3).join(", ")})`);
  }

  const projects = cleanUnique(
    [
      ...(parsedResume?.experience.map((e) => `${e.role} at ${e.company}`) ??
        []),
      ...(parsedResume?.projects.map((p) => p.name) ?? []),
    ],
    2,
  );
  if (projects.length > 0 && candidates.length < count) {
    candidates.push(`Recent project ownership (${projects[0]})`);
  }

  const fallbacks = [
    `${jobTitle} architecture & trade-offs`,
    "Debugging, testing & production reliability",
    "Collaboration & engineering impact",
    "Scalability & execution velocity",
  ];
  for (const fallback of fallbacks) {
    if (candidates.length >= count) break;
    candidates.push(fallback);
  }

  return candidates.slice(0, count);
}

/**
 * Deterministically builds a balanced time-boxed interview agenda summing exactly
 * to `targetDurationSec` (300s / 600s / 900s) tailored to `mode` & `difficulty`.
 */
export function buildInterviewAgenda(params: {
  parsedResume: ParsedResume | null;
  parsedJob: ParsedJob | null;
  jobTitle: string;
  jobCompany: string | null;
  targetDurationSec: number;
  mode?: InterviewMode;
  difficulty?: InterviewDifficulty;
}): InterviewAgenda {
  const {
    parsedResume,
    parsedJob,
    jobTitle,
    jobCompany,
    targetDurationSec,
    mode = DEFAULT_INTERVIEW_MODE,
    difficulty = DEFAULT_INTERVIEW_DIFFICULTY,
  } = params;

  const introRatio = mode === "system_design" ? 0.08 : 0.1;
  const introDurationSec = Math.max(
    30,
    Math.min(75, Math.round(targetDurationSec * introRatio)),
  );
  const wrapUpDurationSec = Math.max(
    45,
    Math.min(90, Math.round(targetDurationSec * 0.13)),
  );
  const coreBudgetSec = Math.max(
    60,
    targetDurationSec - introDurationSec - wrapUpDurationSec,
  );

  const coreCount = coreTopicCountForDuration(targetDurationSec);
  const coreTitles = selectCoreTopicTitles({
    mode,
    parsedJob,
    parsedResume,
    jobTitle,
    jobCompany,
    count: coreCount,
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

  const openingQuestion = (() => {
    if (mode === "system_design") {
      const domainHint = parsedJob?.summary
        ? `a core production system powering ${jobCompany || `this ${jobTitle} team`}`
        : `a scalable production platform for this ${jobTitle} role`;
      return `Today we'll do a system design session focused on ${domainHint} — to start, what clarifying questions or key requirements would you pin down first?`;
    }
    if (mode === "behavioral") {
      return latestCompany
        ? `To kick off our behavioral round, could you share a quick snapshot of your current scope at ${latestCompany} and one project where you had the biggest ownership?`
        : `To kick off our behavioral round, could you give me a quick snapshot of your most recent role and a high-impact project you owned end to end?`;
    }
    if (mode === "technical") {
      return latestCompany
        ? `Let's jump straight into the technical deep-dive — what is the most technically challenging system you've been building at ${latestCompany} recently?`
        : `Let's jump straight into the technical deep-dive — what is the most technically complex system you've built recently?`;
    }
    return latestCompany
      ? `Could you give me a quick overview of what you're building at ${latestCompany} and what draws you to this ${jobTitle} role?`
      : `Could you give me a quick overview of your background and what draws you to this ${jobTitle} role?`;
  })();

  const introTitle =
    mode === "system_design"
      ? "Problem framing"
      : mode === "technical"
        ? "Context & system pick"
        : "Intro & background";

  const introTopic: AgendaTopic = {
    id: "intro",
    title: introTitle,
    kind: "intro",
    durationSec: introDurationSec,
    focusAreas: cleanUnique(
      [
        resumeHighlights[0] ? `Latest experience: ${resumeHighlights[0]}` : null,
        `Set up ${mode.replace("_", " ")} round for ${roleLabel}`,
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

    const modeSpecificHint =
      mode === "behavioral"
        ? "Probe STAR specifics: personal action ('I' vs 'we'), conflict/trade-off, and measurable outcome"
        : mode === "system_design"
          ? "Probe concrete numbers, data schema/API choices, single points of failure, and trade-offs"
          : mode === "technical"
            ? "Probe implementation internals, edge cases, debugging steps, and latency/throughput metrics"
            : null;

    // Put the concrete resume anchor FIRST so it is never truncated by the 3-item cap.
    const focusAreas = cleanUnique(
      [
        mode === "system_design"
          ? modeSpecificHint
          : resumeAnchor
            ? `Anchor to resume: ${resumeAnchor}`
            : null,
        mode !== "system_design" ? modeSpecificHint : null,
        ...topicSkills.slice(0, 2).map((s) => `Practical depth with ${s}`),
        resp ? `Role expectation: ${resp}` : null,
      ],
      3,
    );

    const guidingQuestion =
      mode === "system_design"
        ? `Guide the candidate through ${title} for ${roleLabel}, pushing for concrete trade-offs and failure handling.`
        : mode === "behavioral"
          ? `Ask for a specific STAR story from ${resumeAnchor ?? "their recent experience"} demonstrating ${title}.`
          : resumeAnchor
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
    mode,
    difficulty,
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
