import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  interviewReports,
  interviewSessions,
  interviewTranscriptTurns,
  type InterviewReportRow,
  type InterviewSessionRow,
  type InterviewTranscriptTurnRow,
} from "@/db/schema";
import type {
  InterviewReportItem,
  SessionDetailItem,
  SessionListItem,
  TranscriptTurn,
} from "@/lib/session-schema";

export function serializeSessionListItem(
  row: InterviewSessionRow,
  reportSummary?: {
    overallScore: number | null;
    hireSignal: string | null;
  } | null,
): SessionListItem {
  return {
    id: row.id,
    resumeId: row.resumeId,
    jobId: row.jobId,
    resumeFileName: row.resumeFileName,
    jobTitle: row.jobTitle,
    jobCompany: row.jobCompany,
    roomName: row.roomName,
    status: row.status,
    feedbackStatus: row.feedbackStatus,
    targetDurationSec: row.targetDurationSec,
    actualDurationSec: row.actualDurationSec,
    endedReason: row.endedReason,
    agenda: row.agenda,
    transcriptTurnCount: row.transcriptTurnCount,
    overallScore: reportSummary?.overallScore ?? null,
    hireSignal: reportSummary?.hireSignal ?? null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeTranscriptTurn(
  row: InterviewTranscriptTurnRow,
): TranscriptTurn {
  return {
    id: row.externalId,
    role: row.role,
    text: row.text,
    startOffsetSec: row.startOffsetSec,
    endOffsetSec: row.endOffsetSec,
    topicId: row.topicId,
    interrupted: row.interrupted,
  };
}

export function serializeReport(row: InterviewReportRow): InterviewReportItem {
  return {
    overallScore: row.overallScore,
    hireSignal: row.hireSignal,
    summary: row.summary,
    topicScores: row.topicScores ?? [],
    strengths: row.strengths ?? [],
    gaps: row.gaps ?? [],
    coachingMoments: row.coachingMoments ?? [],
    usage: row.usage ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeSessionDetail(
  row: InterviewSessionRow,
  turns: InterviewTranscriptTurnRow[] = [],
  report: InterviewReportRow | null = null,
): SessionDetailItem {
  return {
    ...serializeSessionListItem(row, report),
    transcript: turns.map(serializeTranscriptTurn),
    recordingStorageKey: row.recordingStorageKey ?? null,
    report: report ? serializeReport(report) : null,
  };
}

const STALE_SESSION_GRACE_SEC = 300; // 5 minutes past target duration

function isSessionStale(row: InterviewSessionRow, nowMs: number): boolean {
  if (row.status !== "created" && row.status !== "in_progress") {
    return false;
  }
  const anchor = row.startedAt ?? row.createdAt;
  const maxAgeMs = (row.targetDurationSec + STALE_SESSION_GRACE_SEC) * 1000;
  return nowMs - anchor.getTime() > maxAgeMs;
}

async function reconcileStaleSessionRow(
  row: InterviewSessionRow,
  nowMs: number,
): Promise<InterviewSessionRow> {
  if (!isSessionStale(row, nowMs)) {
    return row;
  }

  const anchor = row.startedAt ?? row.createdAt;
  const endedAt = new Date(
    Math.min(nowMs, anchor.getTime() + row.targetDurationSec * 1000),
  );
  const nextStatus = row.transcriptTurnCount > 0 ? "completed" : "failed";

  const [updated] = await getDb()
    .update(interviewSessions)
    .set({
      status: nextStatus,
      endedReason: "session_interrupted",
      actualDurationSec: row.actualDurationSec ?? row.targetDurationSec,
      endedAt,
    })
    .where(
      and(
        eq(interviewSessions.id, row.id),
        inArray(interviewSessions.status, ["created", "in_progress"]),
      ),
    )
    .returning();

  return updated ?? row;
}

export async function listUserSessions(
  userId: string,
): Promise<SessionListItem[]> {
  const rows = await getDb()
    .select({
      session: interviewSessions,
      overallScore: interviewReports.overallScore,
      hireSignal: interviewReports.hireSignal,
    })
    .from(interviewSessions)
    .leftJoin(
      interviewReports,
      eq(interviewReports.sessionId, interviewSessions.id),
    )
    .where(eq(interviewSessions.userId, userId))
    .orderBy(desc(interviewSessions.createdAt));

  const nowMs = Date.now();
  const reconciled = await Promise.all(
    rows.map(async (entry) => ({
      session: await reconcileStaleSessionRow(entry.session, nowMs),
      overallScore: entry.overallScore,
      hireSignal: entry.hireSignal,
    })),
  );

  return reconciled.map((entry) =>
    serializeSessionListItem(entry.session, {
      overallScore: entry.overallScore,
      hireSignal: entry.hireSignal,
    }),
  );
}

export async function getUserSession(
  userId: string,
  sessionId: string,
): Promise<SessionDetailItem | null> {
  const db = getDb();
  const [rawRow] = await db
    .select()
    .from(interviewSessions)
    .where(
      and(
        eq(interviewSessions.id, sessionId),
        eq(interviewSessions.userId, userId),
      ),
    )
    .limit(1);

  if (!rawRow) {
    return null;
  }

  const row = await reconcileStaleSessionRow(rawRow, Date.now());

  const [turns, reportRows] = await Promise.all([
    db
      .select()
      .from(interviewTranscriptTurns)
      .where(eq(interviewTranscriptTurns.sessionId, row.id))
      .orderBy(asc(interviewTranscriptTurns.seq)),
    db
      .select()
      .from(interviewReports)
      .where(eq(interviewReports.sessionId, row.id))
      .limit(1),
  ]);

  return serializeSessionDetail(row, turns, reportRows[0] ?? null);
}
