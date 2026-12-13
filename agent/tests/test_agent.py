from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any

import pytest
from livekit import rtc
from livekit.agents import llm, stt, tts
from livekit.agents.language import LanguageCode
from livekit.agents.utils import aio
from livekit.plugins import google
from livekit.plugins.google.beta import gemini_stt

from prepaloud_agent import config as config_mod
from prepaloud_agent.config import AgentConfig
from prepaloud_agent.main import build_llm, build_tts
from prepaloud_agent.metrics import LatencyTracker
from prepaloud_agent.stt import FlushingGeminiSTT, _FlushingRecognizeStream, create_gemini_stt


def _clear_agent_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config_mod, "load_agent_env", lambda: None)
    for var in (
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "GEMINI_STT_MODEL",
        "GEMINI_STT_LANGUAGE",
        "GEMINI_STT_FLUSH_ON_VAD",
        "GEMINI_STT_PREFLIGHT_ON_FLUSH",
        "GEMINI_LLM_MODEL",
        "GEMINI_LLM_THINKING_LEVEL",
        "GEMINI_TTS_MODEL",
        "GEMINI_TTS_VOICE",
        "VAD_MIN_SILENCE_DURATION",
        "MIN_ENDPOINTING_DELAY",
        "MAX_ENDPOINTING_DELAY",
        "EOT_UNLIKELY_THRESHOLD",
    ):
        monkeypatch.delenv(var, raising=False)


def test_config_from_env_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_agent_env(monkeypatch)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    cfg = AgentConfig.from_env()
    assert cfg.gemini_api_key == "test-key"
    assert cfg.stt_model == "gemini-transcribe-live-1"
    assert cfg.stt_language == "en-IN"
    assert cfg.stt_flush_on_vad is True
    assert cfg.stt_preflight_on_flush is True
    assert cfg.llm_model == "gemini-3.5-flash-lite"
    assert cfg.llm_thinking_level == "minimal"
    assert cfg.tts_model == "gemini-3.8-flash-lite-tts"
    assert cfg.tts_voice == "Zephyr"
    assert cfg.vad_min_silence_duration == pytest.approx(0.25)
    assert cfg.min_endpointing_delay == pytest.approx(0.45)
    assert cfg.max_endpointing_delay == pytest.approx(2.0)
    assert cfg.eot_unlikely_threshold is None


def test_config_allows_disabling_thinking_level(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_agent_env(monkeypatch)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_LLM_THINKING_LEVEL", "none")
    monkeypatch.setenv("GEMINI_STT_FLUSH_ON_VAD", "false")

    cfg = AgentConfig.from_env()
    assert cfg.llm_thinking_level is None
    assert cfg.stt_flush_on_vad is False


def test_config_rejects_invalid_thinking_level(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_agent_env(monkeypatch)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_LLM_THINKING_LEVEL", "turbo")

    with pytest.raises(ValueError, match="Invalid GEMINI_LLM_THINKING_LEVEL"):
        AgentConfig.from_env()


def test_create_gemini_stt_switches_between_flushing_and_stock() -> None:
    flushing_cfg = AgentConfig(gemini_api_key="test-key", stt_flush_on_vad=True)
    stock_cfg = AgentConfig(gemini_api_key="test-key", stt_flush_on_vad=False)

    flushing_stt = create_gemini_stt(flushing_cfg)
    stock_stt = create_gemini_stt(stock_cfg)

    assert isinstance(flushing_stt, FlushingGeminiSTT)
    assert flushing_stt.capabilities.manual_flush is True

    assert type(stock_stt) is gemini_stt.STT
    assert stock_stt.capabilities.manual_flush is False


def test_build_llm_and_tts() -> None:
    cfg = AgentConfig(gemini_api_key="test-key")

    llm_plugin = build_llm(cfg)
    assert isinstance(llm_plugin, google.LLM)
    assert llm_plugin.model == "gemini-3.5-flash-lite"

    tts_plugin = build_tts(cfg)
    assert isinstance(tts_plugin, tts.StreamAdapter)
    assert tts_plugin.capabilities.streaming is True
    assert tts_plugin.capabilities.aligned_transcript is True


@dataclass
class _FakeLiveSession:
    calls: list[dict[str, Any]] = field(default_factory=list)

    async def send_realtime_input(self, **kwargs: Any) -> None:
        self.calls.append(kwargs)


async def test_flushing_recognize_stream_sends_audio_stream_end_only_after_audio() -> None:
    stt_instance = FlushingGeminiSTT(
        model="gemini-transcribe-live-1",
        language="en-IN",
        api_key="test-key",
    )
    stream = stt_instance.stream()
    assert isinstance(stream, _FlushingRecognizeStream)
    stream._task.cancel()

    fake_session = _FakeLiveSession()
    frame = rtc.AudioFrame(
        data=bytes(320),
        sample_rate=16000,
        num_channels=1,
        samples_per_channel=160,
    )

    send_task = asyncio.create_task(stream._send_loop(fake_session))
    try:
        stream.flush()
        stream.push_frame(frame)
        stream.flush()
        stream.flush()
        stream.push_frame(frame)
        stream.flush()
        stream.end_input()
        await send_task
    finally:
        await stream.aclose()

    assert len(fake_session.calls) == 4
    assert "audio" in fake_session.calls[0]
    assert fake_session.calls[1] == {"audio_stream_end": True}
    assert "audio" in fake_session.calls[2]
    assert fake_session.calls[3] == {"audio_stream_end": True}


async def test_flushing_recognize_stream_emits_preflight_from_latest_interim_on_flush() -> None:
    stt_instance = FlushingGeminiSTT(
        model="gemini-transcribe-live-1",
        language="en-IN",
        api_key="test-key",
        preflight_on_flush=True,
    )
    stream = stt_instance.stream()
    assert isinstance(stream, _FlushingRecognizeStream)
    stream._task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await stream._task
    isolated_event_ch: aio.Chan[stt.SpeechEvent] = aio.Chan()
    stream._event_ch = isolated_event_ch

    fake_session = _FakeLiveSession()
    frame = rtc.AudioFrame(
        data=bytes(320),
        sample_rate=16000,
        num_channels=1,
        samples_per_channel=160,
    )

    send_task = asyncio.create_task(stream._send_loop(fake_session))
    try:
        stream.push_frame(frame)
        stream._send(
            stt.SpeechEventType.INTERIM_TRANSCRIPT,
            "I built a caching layer",
            LanguageCode("en-IN"),
        )
        stream.flush()
        stream.end_input()
        await send_task

        emitted: list[stt.SpeechEvent] = []
        while not isolated_event_ch.empty():
            emitted.append(isolated_event_ch.recv_nowait())
    finally:
        isolated_event_ch.close()
        await stream.aclose()

    event_types = [ev.type for ev in emitted]
    assert event_types == [
        stt.SpeechEventType.INTERIM_TRANSCRIPT,
        stt.SpeechEventType.PREFLIGHT_TRANSCRIPT,
    ]
    assert emitted[1].alternatives[0].text == "I built a caching layer"
    assert fake_session.calls[-1] == {"audio_stream_end": True}


def test_latency_tracker_records_chat_message_metrics_and_ignores_greeting() -> None:
    tracker = LatencyTracker(stt_flush_enabled=True)

    greeting = llm.ChatMessage(role="assistant", content=["Hello!"])
    assert tracker.on_chat_message(greeting) is None
    assert tracker.turns == []

    tracker.on_user_state_changed("speaking", "listening", now=10.0)
    user_msg = llm.ChatMessage(
        role="user",
        content=["I'm preparing for a full stack role."],
        metrics={"end_of_turn_delay": 0.62, "transcription_delay": 0.44},
    )
    assert tracker.on_chat_message(user_msg) is None

    assert tracker.on_agent_state_changed("speaking", now=11.35) == pytest.approx(1350.0)
    assistant_msg = llm.ChatMessage(
        role="assistant",
        content=["Great, tell me about a recent project."],
        metrics={
            "e2e_latency": 1.38,
            "llm_node_ttft": 0.46,
            "tts_node_ttfb": 0.54,
        },
    )

    record = tracker.on_chat_message(assistant_msg)
    assert record is not None
    assert record.turn_index == 1
    assert record.e2e_latency_ms == pytest.approx(1380.0)
    assert record.vad_to_audio_ms == pytest.approx(1350.0)
    assert record.eou_delay_ms == pytest.approx(620.0)
    assert record.stt_delay_ms == pytest.approx(440.0)
    assert record.llm_ttft_ms == pytest.approx(460.0)
    assert record.tts_ttfb_ms == pytest.approx(540.0)

    tracker.on_user_state_changed("speaking", "listening", now=20.0)
    tracker.on_user_state_changed("listening", "speaking", now=20.2)
    assert tracker.on_agent_state_changed("speaking", now=20.5) is None
