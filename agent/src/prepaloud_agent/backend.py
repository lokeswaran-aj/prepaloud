from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Any

import aiohttp

logger = logging.getLogger("prepaloud.backend")


@dataclass(frozen=True)
class AgendaTopic:
    id: str
    title: str
    kind: str
    duration_sec: int
    focus_areas: list[str] = field(default_factory=list)
    guiding_questions: list[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> AgendaTopic:
        return cls(
            id=str(raw.get("id", "topic")),
            title=str(raw.get("title", "Topic")),
            kind=str(raw.get("kind", "topic")),
            duration_sec=max(15, int(raw.get("durationSec", 120))),
            focus_areas=[str(x) for x in (raw.get("focusAreas") or [])],
            guiding_questions=[str(x) for x in (raw.get("guidingQuestions") or [])],
        )


@dataclass(frozen=True)
class InterviewAgenda:
    total_duration_sec: int
    topics: list[AgendaTopic]
    mode: str = "screening"
    difficulty: str = "standard"

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> InterviewAgenda:
        topics = [AgendaTopic.from_dict(item) for item in (raw.get("topics") or [])]
        total = int(raw.get("totalDurationSec") or sum(t.duration_sec for t in topics) or 600)
        mode = str(raw.get("mode") or "screening").strip().lower() or "screening"
        difficulty = str(raw.get("difficulty") or "standard").strip().lower() or "standard"
        return cls(
            total_duration_sec=total,
            topics=topics,
            mode=mode,
            difficulty=difficulty,
        )


@dataclass(frozen=True)
class SessionContext:
    session_id: str
    room_name: str
    candidate_name: str
    job_title: str
    job_company: str | None
    target_duration_sec: int
    agenda: InterviewAgenda
    parsed_resume: dict[str, Any] | None = None
    parsed_job: dict[str, Any] | None = None
    custom_vocabulary: list[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> SessionContext:
        return cls(
            session_id=str(raw["sessionId"]),
            room_name=str(raw.get("roomName", "")),
            candidate_name=str(raw.get("candidateName") or "Candidate"),
            job_title=str(raw.get("jobTitle") or "Software Engineer"),
            job_company=raw.get("jobCompany") or None,
            target_duration_sec=int(raw.get("targetDurationSec") or 600),
            agenda=InterviewAgenda.from_dict(raw.get("agenda") or {}),
            parsed_resume=raw.get("parsedResume")
            if isinstance(raw.get("parsedResume"), dict)
            else None,
            parsed_job=raw.get("parsedJob") if isinstance(raw.get("parsedJob"), dict) else None,
            custom_vocabulary=[str(x) for x in (raw.get("customVocabulary") or [])],
        )


@dataclass(frozen=True)
class TranscriptTurn:
    id: str
    role: str
    text: str
    start_offset_sec: float
    end_offset_sec: float
    topic_id: str | None = None
    interrupted: bool = False

    def to_payload(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "role": self.role,
            "text": self.text,
            "startOffsetSec": round(max(0.0, self.start_offset_sec), 2),
            "endOffsetSec": round(max(self.start_offset_sec, self.end_offset_sec), 2),
            "topicId": self.topic_id,
            "interrupted": self.interrupted,
        }


def parse_session_id_from_metadata(raw_metadata: str | None) -> str | None:
    """Extract sessionId from LiveKit job metadata JSON."""
    if not raw_metadata or not raw_metadata.strip():
        return None
    try:
        parsed = json.loads(raw_metadata)
    except json.JSONDecodeError:
        logger.warning("Ignoring non-JSON job metadata")
        return None
    if not isinstance(parsed, dict):
        return None
    session_id = parsed.get("sessionId")
    if isinstance(session_id, str) and session_id.strip():
        return session_id.strip()
    return None


class AgentBackendClient:
    """HTTP client for internal Next.js session context & completion callbacks."""

    def __init__(self, *, base_url: str, internal_secret: str, timeout_sec: float = 15.0) -> None:
        self._base_url = base_url.rstrip("/")
        self._headers = {
            "Authorization": f"Bearer {internal_secret}",
            "Content-Type": "application/json",
        }
        self._timeout = aiohttp.ClientTimeout(total=timeout_sec)

    async def fetch_session_context(self, session_id: str) -> SessionContext:
        url = f"{self._base_url}/api/internal/sessions/{session_id}"
        async with (
            aiohttp.ClientSession(timeout=self._timeout) as http,
            http.get(url, headers=self._headers) as resp,
        ):
            if resp.status != 200:
                body = await resp.text()
                raise RuntimeError(f"Failed to fetch session context ({resp.status}): {body[:200]}")
            data = await resp.json()
            return SessionContext.from_dict(data)

    async def complete_session(
        self,
        session_id: str,
        *,
        status: str,
        ended_reason: str,
        actual_duration_sec: int,
        transcript: list[TranscriptTurn],
        usage: dict[str, Any] | None = None,
    ) -> bool:
        url = f"{self._base_url}/api/internal/sessions/{session_id}/complete"
        payload: dict[str, Any] = {
            "status": status,
            "endedReason": ended_reason,
            "actualDurationSec": max(0, actual_duration_sec),
            "transcript": [turn.to_payload() for turn in transcript],
        }
        if usage is not None:
            payload["usage"] = usage

        try:
            async with (
                aiohttp.ClientSession(timeout=self._timeout) as http,
                http.post(url, headers=self._headers, json=payload) as resp,
            ):
                if resp.status != 200:
                    body = await resp.text()
                    logger.error(
                        "Session completion callback failed (%s): %s",
                        resp.status,
                        body[:200],
                    )
                    return False
                logger.info(
                    "Persisted session %s (%s, %d turns, %ds)",
                    session_id,
                    ended_reason,
                    len(transcript),
                    actual_duration_sec,
                )
                return True
        except Exception:
            logger.exception("Error posting session completion for %s", session_id)
            return False

    async def upload_recording(
        self,
        session_id: str,
        audio_bytes: bytes,
        *,
        content_type: str = "audio/mpeg",
    ) -> str | None:
        """Upload the recorded interview MP3 to Next.js internal endpoint (stored in GCS)."""
        if not audio_bytes:
            return None

        url = f"{self._base_url}/api/internal/sessions/{session_id}/recording"
        headers = {
            "Authorization": self._headers["Authorization"],
            "Content-Type": content_type,
        }
        upload_timeout = aiohttp.ClientTimeout(total=45.0)

        try:
            async with (
                aiohttp.ClientSession(timeout=upload_timeout) as http,
                http.put(url, headers=headers, data=audio_bytes) as resp,
            ):
                if resp.status != 200:
                    body = await resp.text()
                    logger.error(
                        "Recording upload failed for %s (%s): %s",
                        session_id,
                        resp.status,
                        body[:200],
                    )
                    return None
                payload = await resp.json()
                key = payload.get("recordingStorageKey") if isinstance(payload, dict) else None
                logger.info(
                    "Uploaded recording for session %s (%d bytes -> %s)",
                    session_id,
                    len(audio_bytes),
                    key or "saved",
                )
                return str(key) if key else None
        except Exception:
            logger.exception("Error uploading recording for %s", session_id)
            return None
