from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import av
import numpy as np
import pytest
from livekit import rtc
from livekit.agents import llm, stt, tts
from livekit.agents.language import LanguageCode
from livekit.agents.utils import aio
from livekit.plugins import google
from livekit.plugins.google.beta import gemini_stt

from prepaloud_agent import config as config_mod
from prepaloud_agent.backend import (
    AgendaTopic,
    InterviewAgenda,
    SessionContext,
    parse_session_id_from_metadata,
)
from prepaloud_agent.config import AgentConfig
from prepaloud_agent.main import build_llm, build_tts
from prepaloud_agent.metrics import LatencyTracker
from prepaloud_agent.recording import (
    SessionAudioRecorder,
    _SpoolAudioInput,
    _SpoolAudioOutput,
    encode_spool_to_mono_mp3,
)
from prepaloud_agent.stt import FlushingGeminiSTT, _FlushingRecognizeStream, create_gemini_stt
from prepaloud_agent.workflow import (
    InterviewWorkflow,
    StreamingSpeechSanitizer,
    TranscriptRecorder,
    build_interview_instructions,
    sanitize_spoken_text,
)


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

    payload = tracker.to_usage_payload()
    assert payload["turnCount"] == 1
    assert payload["e2eLatencyP50Ms"] == pytest.approx(1380.0)


def test_parse_session_id_from_metadata() -> None:
    assert parse_session_id_from_metadata('{"sessionId": "abc-123"}') == "abc-123"
    assert parse_session_id_from_metadata("") is None
    assert parse_session_id_from_metadata("not-json") is None
    assert parse_session_id_from_metadata('{"other": 1}') is None


def _sample_session_context(total_sec: int = 600) -> SessionContext:
    return SessionContext(
        session_id="sess-1",
        room_name="prepaloud-sess-1",
        candidate_name="Lokeswaran",
        job_title="Senior Full-Stack Engineer",
        job_company="Stripe",
        target_duration_sec=total_sec,
        agenda=InterviewAgenda(
            total_duration_sec=total_sec,
            topics=[
                AgendaTopic(id="intro", title="Intro & background", kind="intro", duration_sec=60),
                AgendaTopic(
                    id="topic-1-frontend",
                    title="Frontend Architecture",
                    kind="topic",
                    duration_sec=225,
                    focus_areas=["React rendering", "Next.js caching"],
                ),
                AgendaTopic(
                    id="topic-2-backend",
                    title="Backend & Databases",
                    kind="topic",
                    duration_sec=225,
                    focus_areas=["PostgreSQL indexing"],
                ),
                AgendaTopic(id="wrap-up", title="Wrap-up", kind="wrap_up", duration_sec=90),
            ],
        ),
        parsed_resume={"name": "Lokeswaran", "skills": ["TypeScript", "Next.js", "PostgreSQL"]},
        parsed_job={"title": "Senior Full-Stack Engineer", "mustHaveSkills": ["React", "SQL"]},
        custom_vocabulary=["Stripe", "Next.js", "PostgreSQL"],
    )


def test_build_interview_instructions_includes_resume_job_and_agenda() -> None:
    ctx = SessionContext(
        session_id="sess-1",
        room_name="prepaloud-sess-1",
        candidate_name="Lokeswaran",
        job_title="Full-Stack Engineer",
        job_company="ElevenLabs",
        target_duration_sec=600,
        agenda=_sample_session_context().agenda,
        parsed_resume={
            "name": "Lokeswaran",
            "experience": [
                {
                    "role": "AI Engineer",
                    "company": "Gnani AI",
                    "startDate": "June 2026",
                    "endDate": "Present",
                    "highlights": ["Launched GyaaniJyotish reaching 1.1M+ callers."],
                }
            ],
            "projects": [
                {
                    "name": "Open Fiesta",
                    "description": None,
                    "technologies": ["Next.js", "Postgres"],
                    "highlights": ["Launched AI chat platform with 200+ models."],
                }
            ],
            "achievements": ["Gemini 3 Hackathon 2nd Prize"],
            "skills": ["TypeScript", "Next.js", "PostgreSQL"],
        },
        parsed_job={"title": "Full-Stack Engineer", "mustHaveSkills": ["React", "SQL"]},
        custom_vocabulary=["ElevenLabs", "Next.js", "PostgreSQL"],
    )
    prompt = build_interview_instructions(ctx)

    assert "Lokeswaran" in prompt
    assert "Full-Stack Engineer at ElevenLabs" in prompt
    assert "Frontend Architecture" in prompt
    assert "Backend & Databases" in prompt
    assert "advance_topic" in prompt
    assert "[CURRENT / LATEST ROLE]" in prompt
    assert "GyaaniJyotish" in prompt
    assert "Launched AI chat platform with 200+ models." in prompt
    assert "Gemini 3 Hackathon 2nd Prize" in prompt
    assert "[TIME WARNING]" not in prompt
    assert "[PACE UPDATE]" not in prompt


def test_streaming_speech_sanitizer_strips_leaked_tags_across_chunks() -> None:
    sanitizer = StreamingSpeechSanitizer()
    chunks = [
        "<instr",
        "uctions> [TIME WARNING] About 1 minute remaining in the interview.",
        " Naturally inform the candidate. </instruc",
        "tions>We are just coming up on time.Do you use Next.js or ",
        "[PACE UPDATE] FastAPI?",
    ]
    emitted = "".join(sanitizer.push(c) for c in chunks) + sanitizer.flush()

    assert "<instructions>" not in emitted
    assert "TIME WARNING" not in emitted
    assert "PACE UPDATE" not in emitted
    assert emitted == "We are just coming up on time. Do you use Next.js or FastAPI?"

    # Raw leaked Gemini tool-call markup (even without a closing '>') is also stripped.
    raw_call_sanitizer = StreamingSpeechSanitizer()
    raw_chunks = [
        "<call:default_api:",
        "advance_topic{summary:Moving to next topic}",
        "So on Thoughtworks, how did you scale that?",
    ]
    raw_emitted = "".join(raw_call_sanitizer.push(c) for c in raw_chunks) + (
        raw_call_sanitizer.flush()
    )
    assert raw_emitted == "So on Thoughtworks, how did you scale that?"

    raw_only = StreamingSpeechSanitizer()
    assert raw_only.push("<call:default_api:advance_topic{summary:Done}") + raw_only.flush() == ""


def test_transcript_recorder_computes_audio_aligned_offsets() -> None:
    recorder = TranscriptRecorder(started_wall_time=1000.0)
    recorder._get_active_topic_id = lambda: "topic-1-frontend"

    msg = llm.ChatMessage(
        role="user",
        content=["We migrated to Drizzle ORM."],
        metrics={"started_speaking_at": 1012.5, "stopped_speaking_at": 1016.2},
    )
    turn = recorder.record_message(msg)
    assert turn is not None
    assert turn.topic_id == "topic-1-frontend"
    assert turn.start_offset_sec == pytest.approx(12.5)
    assert turn.end_offset_sec == pytest.approx(16.2)
    assert turn.to_payload()["startOffsetSec"] == 12.5

    leaked = llm.ChatMessage(
        role="assistant",
        content=[
            "<instructions> [TIME WARNING] 1 minute left. </instructions>"
            "Thanks for sharing.What made you pick Redis?"
        ],
    )
    assistant_turn = recorder.record_message(leaked)
    assert assistant_turn is not None
    assert assistant_turn.text == "Thanks for sharing. What made you pick Redis?"
    assert sanitize_spoken_text("Built with Next.js.Great!") == "Built with Next.js. Great!"


async def test_workflow_pacing_injects_nudge_and_one_minute_warning() -> None:
    ctx = _sample_session_context(total_sec=600)
    workflow = InterviewWorkflow(ctx)

    class _FakeAgent:
        def __init__(self) -> None:
            self.chat_ctx = llm.ChatContext()
            self.injected: list[str] = []

        async def update_chat_ctx(self, new_ctx: llm.ChatContext) -> None:
            self.chat_ctx = new_ctx
            last = new_ctx.items[-1]
            if isinstance(last, llm.ChatMessage) and last.text_content:
                self.injected.append(last.text_content)

    class _FakeSession:
        def __init__(self) -> None:
            self.shutdown_called = False

        def shutdown(self, *, drain: bool = True) -> None:
            self.shutdown_called = True

    agent = _FakeAgent()
    session = _FakeSession()

    # Simulate t=45s (15s before 60s intro ends) -> soft nudge injected once.
    workflow.started_monotonic -= 45.0
    assert await workflow.check_pacing_tick(session, agent) is False  # type: ignore[arg-type]
    assert len(agent.injected) == 1
    assert "Frontend Architecture" in agent.injected[0]
    assert "[PACE UPDATE]" not in agent.injected[0]

    # Simulate t=545s (55s remaining) -> 1-minute warning injected and jumped to wrap-up.
    workflow.started_monotonic -= 500.0
    assert await workflow.check_pacing_tick(session, agent) is False  # type: ignore[arg-type]
    assert any("1 minute remains" in note for note in agent.injected)
    assert all("[TIME WARNING]" not in note for note in agent.injected)
    assert workflow.current_topic_id == "wrap-up"

    # Stopping the workflow freezes elapsed_sec and suppresses any further pacing ticks.
    workflow.mark_stopped()
    frozen = workflow.elapsed_sec
    injected_before = len(agent.injected)
    await asyncio.sleep(0.05)
    assert workflow.elapsed_sec == pytest.approx(frozen)
    assert await workflow.check_pacing_tick(session, agent) is True  # type: ignore[arg-type]
    assert len(agent.injected) == injected_before


async def test_request_topic_advance_guards_premature_hops_and_early_wrap_up() -> None:
    ctx = _sample_session_context(total_sec=600)
    workflow = InterviewWorkflow(ctx)

    # Intro -> Topic 1 is allowed immediately.
    assert workflow.can_advance_topic_now() is True
    advanced, _ = await workflow.request_topic_advance(summary="intro done")
    assert advanced is True
    assert workflow.current_topic_id == "topic-1-frontend"

    # Immediately trying to skip Topic 1 after <60s without a nudge is blocked (and gated).
    assert workflow.can_advance_topic_now() is False
    advanced, guidance = await workflow.request_topic_advance(summary="shallow answer")
    assert advanced is False
    assert workflow.current_topic_id == "topic-1-frontend"
    assert "follow-up" in guidance.lower()

    # After 75s on Topic 1, advancing to Topic 2 succeeds.
    workflow._topic_started_monotonic -= 75.0
    workflow.started_monotonic -= 120.0
    assert workflow.can_advance_topic_now() is True
    advanced, _ = await workflow.request_topic_advance(summary="covered frontend")
    assert advanced is True
    assert workflow.current_topic_id == "topic-2-backend"

    # Even after 75s on the last core topic, jumping to wrap-up with ~6.5 min left is blocked!
    workflow._topic_started_monotonic -= 75.0
    workflow.started_monotonic -= 90.0
    assert workflow.can_advance_topic_now() is False
    advanced, guidance = await workflow.request_topic_advance(summary="covered backend")
    assert advanced is False
    assert workflow.current_topic_id == "topic-2-backend"
    assert "do not move to wrap-up yet" in guidance.lower()

    # Once <=90s remain in the interview, moving to wrap-up is permitted.
    workflow.started_monotonic -= 320.0  # ~530s elapsed -> ~70s remaining
    assert workflow.can_advance_topic_now() is True
    advanced, _ = await workflow.request_topic_advance(summary="ready to wrap up")
    assert advanced is True
    assert workflow.current_topic_id == "wrap-up"
    assert workflow.can_advance_topic_now() is False


def test_interview_modes_and_difficulty_tailor_instructions() -> None:
    base = _sample_session_context(total_sec=900)
    sd_ctx = SessionContext(
        session_id=base.session_id,
        room_name=base.room_name,
        candidate_name=base.candidate_name,
        job_title=base.job_title,
        job_company=base.job_company,
        target_duration_sec=900,
        agenda=InterviewAgenda(
            total_duration_sec=900,
            topics=base.agenda.topics,
            mode="system_design",
            difficulty="bar_raiser",
        ),
        parsed_resume=base.parsed_resume,
        parsed_job=base.parsed_job,
    )
    sd_prompt = build_interview_instructions(sd_ctx)
    assert "system design interview" in sd_prompt.lower()
    assert "bar-raiser" in sd_prompt.lower()

    beh_ctx = SessionContext(
        session_id=base.session_id,
        room_name=base.room_name,
        candidate_name=base.candidate_name,
        job_title=base.job_title,
        job_company=base.job_company,
        target_duration_sec=300,
        agenda=InterviewAgenda(
            total_duration_sec=300,
            topics=base.agenda.topics,
            mode="behavioral",
            difficulty="supportive",
        ),
    )
    beh_prompt = build_interview_instructions(beh_ctx)
    assert "star" in beh_prompt.lower()
    assert "encouraging" in beh_prompt.lower()
    # 5-minute interview scales wrap-up guard to 60s instead of 90s.
    assert InterviewWorkflow(beh_ctx).wrap_up_guard_remaining_sec == pytest.approx(60.0)


async def test_spool_session_audio_recorder_mixes_rates_trims_interruptions_and_soft_limits(
    tmp_path: Path,
) -> None:
    import io as stdlib_io
    from types import SimpleNamespace

    from livekit.agents.voice import io as voice_io

    class _DummyInput(voice_io.AudioInput):
        def __init__(self, frames: list[rtc.AudioFrame]) -> None:
            super().__init__(label="dummy-in")
            self._iter = iter(frames)

        async def __anext__(self) -> rtc.AudioFrame:
            try:
                return next(self._iter)
            except StopIteration as exc:
                raise StopAsyncIteration from exc

    class _DummyOutput(voice_io.AudioOutput):
        def __init__(self) -> None:
            super().__init__(
                label="dummy-out",
                capabilities=voice_io.AudioOutputCapabilities(pause=True),
            )
            self.captured: list[rtc.AudioFrame] = []

        async def capture_frame(self, frame: rtc.AudioFrame) -> None:
            await super().capture_frame(frame)
            self.captured.append(frame)

        def flush(self) -> None:
            super().flush()

        def clear_buffer(self) -> None:
            pass

    # Build 1.0s of 48 kHz mono candidate speech (50 x 20ms frames) at 0.85 amplitude.
    t_in = np.linspace(0, 1.0, 48_000, endpoint=False, dtype=np.float32)
    pcm_in = (0.85 * np.sin(2 * np.pi * 440 * t_in) * 32767.0).astype("<i2")
    in_frames = [
        rtc.AudioFrame(
            data=pcm_in[i * 960 : (i + 1) * 960].tobytes(),
            sample_rate=48_000,
            num_channels=1,
            samples_per_channel=960,
        )
        for i in range(50)
    ]

    # Build 2.0s of 24 kHz mono agent speech at 0.85 amplitude, interrupted after 0.6s.
    t_out = np.linspace(0, 2.0, 48_000, endpoint=False, dtype=np.float32)
    pcm_out = (0.85 * np.sin(2 * np.pi * 660 * t_out) * 32767.0).astype("<i2")
    out_frame = rtc.AudioFrame(
        data=pcm_out.tobytes(),
        sample_rate=24_000,
        num_channels=1,
        samples_per_channel=48_000,
    )

    dummy_in = _DummyInput(in_frames)
    dummy_out = _DummyOutput()
    fake_session = SimpleNamespace(
        input=SimpleNamespace(audio=dummy_in),
        output=SimpleNamespace(audio=dummy_out),
    )

    recorder = SessionAudioRecorder(fake_session, session_id="test-spool")  # type: ignore[arg-type]
    assert await recorder.start() is True
    assert isinstance(fake_session.input.audio, _SpoolAudioInput)
    assert isinstance(fake_session.output.audio, _SpoolAudioOutput)
    assert recorder.started_wall_time is not None
    t0 = recorder.started_wall_time

    # Stream input frames directly with deterministic timestamps at [0.0s .. 1.0s).
    for idx, frame in enumerate(in_frames):
        recorder._enqueue_input(t0 + idx * 0.02, frame)

    # Capture 2.0s TTS output, but report only 0.6s played starting at t0 + 0.5s (barge-in).
    await fake_session.output.audio.capture_frame(out_frame)
    fake_session.output.audio.flush()
    fake_session.output.audio.on_playback_started(created_at=t0 + 0.5)
    fake_session.output.audio.on_playback_progressed(started_at=t0 + 0.5, offset=0.0, duration=0.6)
    fake_session.output.audio.on_playback_finished(playback_position=0.6, interrupted=True)

    # Downstream audio output must receive the frame untouched.
    assert len(dummy_out.captured) == 1

    mp3_bytes = await recorder.finalize()
    assert mp3_bytes is not None
    assert len(mp3_bytes) > 2000

    # Decode MP3 and confirm interruption trimming (~1.1s total, not 2.5s) and clean audio.
    with av.open(stdlib_io.BytesIO(mp3_bytes), mode="r", format="mp3") as container:
        decoded = np.concatenate([f.to_ndarray().reshape(-1) for f in container.decode(audio=0)])
        duration_sec = decoded.size / 24_000.0
        assert 0.95 <= duration_sec <= 1.35
        assert float(np.max(np.abs(decoded))) <= 1.0

    # Missing or empty spool files cleanly return empty bytes.
    assert encode_spool_to_mono_mp3(tmp_path / "missing.pcmspool") == b""
