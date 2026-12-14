from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from dotenv import dotenv_values, load_dotenv

ThinkingLevel = Literal["minimal", "low", "medium", "high"]

DEFAULT_STT_MODEL = "gemini-transcribe-live-1"
DEFAULT_STT_LANGUAGE = "en-IN"
DEFAULT_LLM_MODEL = "gemini-3.5-flash-lite"
DEFAULT_LLM_THINKING_LEVEL: ThinkingLevel = "minimal"
DEFAULT_TTS_MODEL = "gemini-3.8-flash-lite-tts"
DEFAULT_TTS_VOICE = "Zephyr"
DEFAULT_AGENT_NAME = "prepaloud-interviewer"
DEFAULT_API_BASE_URL = "http://localhost:3000"
DEFAULT_API_INTERNAL_SECRET = "prepaloud-local-agent-secret"

_VALID_THINKING_LEVELS: set[str] = {"minimal", "low", "medium", "high"}


def _agent_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _parse_float(raw: str | None, default: float) -> float:
    if raw is None or not raw.strip():
        return default
    return float(raw.strip())


def _parse_optional_float(raw: str | None) -> float | None:
    if raw is None or not raw.strip():
        return None
    return float(raw.strip())


def _parse_thinking_level(raw: str | None) -> ThinkingLevel | None:
    if raw is None:
        return DEFAULT_LLM_THINKING_LEVEL
    normalized = raw.strip().lower()
    if normalized in {"", "none", "off", "disabled"}:
        return None
    if normalized not in _VALID_THINKING_LEVELS:
        valid = ", ".join(sorted(_VALID_THINKING_LEVELS))
        raise ValueError(
            f"Invalid GEMINI_LLM_THINKING_LEVEL={raw!r}. Expected one of: {valid}, or 'none'."
        )
    return normalized  # type: ignore[return-value]


def load_agent_env() -> None:
    """Load local env files and ensure Gemini v1beta API version is configured."""
    agent_dir = _agent_root()
    load_dotenv(agent_dir / ".env.local")
    load_dotenv(agent_dir / ".env")

    # LiveKit google plugin 1.9.2 requires v1beta for GeminiTTS (`gemini-3.8-flash-lite-tts`).
    os.environ.setdefault("GOOGLE_GENAI_API_VERSION", "v1beta")

    # Convenience fallback for monorepo local dev: reuse GEMINI_API_KEY from web/.env.local
    # if agent/.env.local hasn't been created yet.
    if not os.getenv("GEMINI_API_KEY") and not os.getenv("GOOGLE_API_KEY"):
        web_env = agent_dir.parent / "web" / ".env.local"
        if web_env.exists():
            web_values = dotenv_values(web_env)
            key = web_values.get("GEMINI_API_KEY") or web_values.get("GOOGLE_API_KEY")
            if key:
                os.environ["GEMINI_API_KEY"] = key


@dataclass(frozen=True)
class AgentConfig:
    gemini_api_key: str
    stt_model: str = DEFAULT_STT_MODEL
    stt_language: str = DEFAULT_STT_LANGUAGE
    stt_flush_on_vad: bool = True
    stt_preflight_on_flush: bool = True
    llm_model: str = DEFAULT_LLM_MODEL
    llm_thinking_level: ThinkingLevel | None = DEFAULT_LLM_THINKING_LEVEL
    tts_model: str = DEFAULT_TTS_MODEL
    tts_voice: str = DEFAULT_TTS_VOICE
    enable_thinking_audio: bool = False
    agent_name: str = DEFAULT_AGENT_NAME
    api_base_url: str = DEFAULT_API_BASE_URL
    api_internal_secret: str = DEFAULT_API_INTERNAL_SECRET
    vad_min_silence_duration: float = 0.25
    min_endpointing_delay: float = 0.45
    max_endpointing_delay: float = 2.0
    eot_unlikely_threshold: float | None = None
    false_interruption_timeout: float = 1.0
    user_away_timeout: float = 15.0

    @classmethod
    def from_env(cls) -> AgentConfig:
        load_agent_env()

        gemini_api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
        if not gemini_api_key:
            raise RuntimeError(
                "Missing GEMINI_API_KEY (or GOOGLE_API_KEY). "
                "Copy agent/.env.example to agent/.env.local and set GEMINI_API_KEY."
            )

        return cls(
            gemini_api_key=gemini_api_key,
            stt_model=os.getenv("GEMINI_STT_MODEL", DEFAULT_STT_MODEL).strip() or DEFAULT_STT_MODEL,
            stt_language=os.getenv("GEMINI_STT_LANGUAGE", DEFAULT_STT_LANGUAGE).strip()
            or DEFAULT_STT_LANGUAGE,
            stt_flush_on_vad=_parse_bool(os.getenv("GEMINI_STT_FLUSH_ON_VAD"), default=True),
            stt_preflight_on_flush=_parse_bool(
                os.getenv("GEMINI_STT_PREFLIGHT_ON_FLUSH"), default=True
            ),
            llm_model=os.getenv("GEMINI_LLM_MODEL", DEFAULT_LLM_MODEL).strip() or DEFAULT_LLM_MODEL,
            llm_thinking_level=_parse_thinking_level(os.getenv("GEMINI_LLM_THINKING_LEVEL")),
            tts_model=os.getenv("GEMINI_TTS_MODEL", DEFAULT_TTS_MODEL).strip() or DEFAULT_TTS_MODEL,
            tts_voice=os.getenv("GEMINI_TTS_VOICE", DEFAULT_TTS_VOICE).strip() or DEFAULT_TTS_VOICE,
            enable_thinking_audio=_parse_bool(os.getenv("ENABLE_THINKING_AUDIO"), default=False),
            agent_name=os.getenv("LIVEKIT_AGENT_NAME", DEFAULT_AGENT_NAME).strip()
            or DEFAULT_AGENT_NAME,
            api_base_url=(
                os.getenv("PREPALOUD_API_URL", DEFAULT_API_BASE_URL).strip().rstrip("/")
                or DEFAULT_API_BASE_URL
            ),
            api_internal_secret=(
                os.getenv("AGENT_INTERNAL_SECRET", DEFAULT_API_INTERNAL_SECRET).strip()
                or DEFAULT_API_INTERNAL_SECRET
            ),
            vad_min_silence_duration=_parse_float(
                os.getenv("VAD_MIN_SILENCE_DURATION"), default=0.25
            ),
            min_endpointing_delay=_parse_float(os.getenv("MIN_ENDPOINTING_DELAY"), default=0.45),
            max_endpointing_delay=_parse_float(os.getenv("MAX_ENDPOINTING_DELAY"), default=2.0),
            eot_unlikely_threshold=_parse_optional_float(os.getenv("EOT_UNLIKELY_THRESHOLD")),
            false_interruption_timeout=_parse_float(
                os.getenv("FALSE_INTERRUPTION_TIMEOUT"), default=1.0
            ),
            user_away_timeout=_parse_float(os.getenv("USER_AWAY_TIMEOUT"), default=15.0),
        )
