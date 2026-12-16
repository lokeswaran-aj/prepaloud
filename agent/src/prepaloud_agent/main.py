from __future__ import annotations

import asyncio
import logging
import os

from google.genai import types
from livekit import agents
from livekit.agents import (
    AgentServer,
    AgentSession,
    BackgroundAudioPlayer,
    BuiltinAudioClip,
    EndpointingOptions,
    InterruptionOptions,
    PreemptiveGenerationOptions,
    TurnHandlingOptions,
    UserStateChangedEvent,
    inference,
    tokenize,
    tts,
)
from livekit.agents.worker import ServerEnvOption
from livekit.plugins import google, silero

from prepaloud_agent.backend import (
    AgentBackendClient,
    SessionContext,
    parse_session_id_from_metadata,
)
from prepaloud_agent.config import DEFAULT_AGENT_NAME, AgentConfig, load_agent_env
from prepaloud_agent.metrics import LatencyTracker
from prepaloud_agent.persona import SAMPLE_CUSTOM_VOCABULARY, RecruiterAgent
from prepaloud_agent.recording import SessionAudioRecorder
from prepaloud_agent.stt import create_gemini_stt
from prepaloud_agent.workflow import (
    InterviewWorkflow,
    TranscriptRecorder,
    build_interview_instructions,
)

# Ensure .env.local / .env and GOOGLE_GENAI_API_VERSION=v1beta are loaded before CLI startup.
load_agent_env()

logger = logging.getLogger("prepaloud.agent")


def load_vad(min_silence_duration: float = 0.25) -> agents.vad.VAD:
    return silero.VAD.load(
        min_speech_duration=0.05,
        min_silence_duration=min_silence_duration,
        prefix_padding_duration=0.30,
        activation_threshold=0.45,
    )


def build_llm(config: AgentConfig) -> google.LLM:
    llm_kwargs: dict[str, object] = {
        "model": config.llm_model,
        "api_key": config.gemini_api_key,
    }
    if config.llm_thinking_level is not None:
        llm_kwargs["thinking_config"] = types.ThinkingConfig(
            thinking_level=types.ThinkingLevel(config.llm_thinking_level.upper())
        )
    return google.LLM(**llm_kwargs)  # type: ignore[arg-type]


def build_tts(config: AgentConfig) -> tts.TTS:
    raw_tts = google.beta.GeminiTTS(
        model=config.tts_model,
        voice_name=config.tts_voice,
        api_key=config.gemini_api_key,
    )
    # Flush short opening reaction sentences immediately while the LLM streams the follow-up.
    return tts.StreamAdapter(
        tts=raw_tts,
        sentence_tokenizer=tokenize.basic.SentenceTokenizer(
            min_sentence_len=12,
            stream_context_len=5,
        ),
    )


def build_session(
    config: AgentConfig,
    *,
    vad: agents.vad.VAD | None = None,
    custom_vocabulary: list[str] | None = None,
) -> AgentSession:
    stt_plugin = create_gemini_stt(
        config,
        custom_vocabulary=custom_vocabulary or SAMPLE_CUSTOM_VOCABULARY,
    )
    llm_plugin = build_llm(config)
    tts_plugin = build_tts(config)

    turn_detector = (
        inference.TurnDetector(
            version="v1-mini",
            unlikely_threshold=config.eot_unlikely_threshold,
        )
        if config.eot_unlikely_threshold is not None
        else inference.TurnDetector(version="v1-mini")
    )

    return AgentSession(
        stt=stt_plugin,
        llm=llm_plugin,
        tts=tts_plugin,
        vad=vad or load_vad(min_silence_duration=config.vad_min_silence_duration),
        use_tts_aligned_transcript=True,
        user_away_timeout=config.user_away_timeout,
        aec_warmup_duration=None,
        turn_handling=TurnHandlingOptions(
            turn_detection=turn_detector,
            endpointing=EndpointingOptions(
                mode="fixed",
                min_delay=config.min_endpointing_delay,
                max_delay=config.max_endpointing_delay,
            ),
            interruption=InterruptionOptions(
                enabled=True,
                mode="vad",
                min_duration=0.15,
                min_words=0,
                false_interruption_timeout=config.false_interruption_timeout,
                resume_false_interruption=True,
                discard_audio_if_uninterruptible=False,
            ),
            preemptive_generation=PreemptiveGenerationOptions(
                enabled=True,
                preemptive_tts=True,
            ),
        ),
    )


def _build_agent_server() -> AgentServer:
    raw_port = os.getenv("PORT", "").strip()
    port: int | ServerEnvOption[int] = (
        int(raw_port) if raw_port else ServerEnvOption(dev_default=0, prod_default=8081)
    )
    raw_idle = os.getenv("AGENT_NUM_IDLE_PROCESSES", "").strip()
    prod_idle = max(0, int(raw_idle)) if raw_idle else 1
    return AgentServer(
        port=port,
        num_idle_processes=ServerEnvOption(dev_default=0, prod_default=prod_idle),
        initialize_process_timeout=30.0,
        shutdown_process_timeout=60.0,
    )


server = _build_agent_server()
_agent_name = os.getenv("LIVEKIT_AGENT_NAME", DEFAULT_AGENT_NAME).strip() or DEFAULT_AGENT_NAME


def prewarm(proc: agents.JobProcess) -> None:
    try:
        min_silence = AgentConfig.from_env().vad_min_silence_duration
    except Exception:
        min_silence = 0.25
    proc.userdata["vad"] = load_vad(min_silence_duration=min_silence)


server.setup_fnc = prewarm


@server.rtc_session(agent_name=_agent_name)
async def entrypoint(ctx: agents.JobContext) -> None:
    config = AgentConfig.from_env()
    session_id = parse_session_id_from_metadata(ctx.job.metadata)
    backend = AgentBackendClient(
        base_url=config.api_base_url,
        internal_secret=config.api_internal_secret,
    )

    session_context: SessionContext | None = None
    workflow: InterviewWorkflow | None = None
    recorder: TranscriptRecorder | None = None

    if session_id:
        logger.info("Fetching interview session context for session_id=%s", session_id)
        session_context = await backend.fetch_session_context(session_id)
        workflow = InterviewWorkflow(session_context)
        recorder = TranscriptRecorder(started_wall_time=workflow.started_wall_time)

    logger.info(
        "Starting PrepAloud voice agent | session=%s | stt=%s (%s, flush=%s, preflight=%s) "
        "| llm=%s (thinking=%s) | tts=%s (%s)",
        session_id or "standalone",
        config.stt_model,
        config.stt_language,
        config.stt_flush_on_vad,
        config.stt_preflight_on_flush,
        config.llm_model,
        config.llm_thinking_level or "default",
        config.tts_model,
        config.tts_voice,
    )

    custom_vocab = (
        session_context.custom_vocabulary
        if session_context and session_context.custom_vocabulary
        else SAMPLE_CUSTOM_VOCABULARY
    )

    session = build_session(
        config,
        vad=ctx.proc.userdata.get("vad"),
        custom_vocabulary=custom_vocab,
    )
    tracker = LatencyTracker(stt_flush_enabled=config.stt_flush_on_vad)
    tracker.attach(session)

    if workflow is not None and recorder is not None:
        workflow.bind_user_state(session)
        recorder.attach(session, get_active_topic_id=lambda: workflow.current_topic_id)

    away_nudges = 0

    @session.on("user_state_changed")
    def _on_user_away(ev: UserStateChangedEvent) -> None:
        nonlocal away_nudges
        if ev.new_state == "speaking":
            away_nudges = 0
            return
        if ev.new_state != "away":
            return

        away_nudges += 1
        if away_nudges == 1:
            session.generate_reply(
                instructions=(
                    "The candidate has been silent for a bit. Gently check in — let them know "
                    "they can take their time or ask if they'd like you to rephrase the question."
                )
            )
        elif away_nudges >= 2:
            logger.info("Candidate inactive after follow-up prompt; shutting down session.")
            if workflow is not None:
                workflow.ended_reason = "user_away"
            session.shutdown(drain=False)

    background_audio: BackgroundAudioPlayer | None = None
    audio_recorder: SessionAudioRecorder | None = None
    persisted = False

    @session.on("close")
    def _on_session_close(_ev: object) -> None:
        if workflow is not None:
            workflow.mark_stopped()
        ctx.shutdown(reason=workflow.ended_reason if workflow is not None else "session_closed")

    async def _on_shutdown() -> None:
        nonlocal persisted
        if workflow is not None:
            await workflow.stop_pacing()
        if background_audio is not None:
            await background_audio.aclose()
        tracker.log_summary()

        if not persisted and session_id and workflow is not None and recorder is not None:
            persisted = True
            if audio_recorder is not None:
                active_audio_recorder = audio_recorder
                active_session_id = session_id
                try:

                    async def _finalize_and_upload() -> None:
                        mp3_bytes = await active_audio_recorder.finalize()
                        if mp3_bytes:
                            await backend.upload_recording(active_session_id, mp3_bytes)

                    await asyncio.wait_for(_finalize_and_upload(), timeout=25.0)
                except TimeoutError:
                    logger.warning(
                        "Timed out finalizing/uploading audio recording for session=%s; "
                        "continuing to persist transcript.",
                        session_id,
                    )
                except Exception:
                    logger.exception(
                        "Audio recording finalize/upload failed for session=%s; "
                        "continuing to persist transcript.",
                        session_id,
                    )
            await backend.complete_session(
                session_id,
                status="completed",
                ended_reason=workflow.ended_reason,
                actual_duration_sec=int(round(workflow.elapsed_sec)),
                transcript=recorder.turns,
                usage=tracker.to_usage_payload(),
            )

    ctx.add_shutdown_callback(_on_shutdown)

    agent = (
        RecruiterAgent(
            instructions=build_interview_instructions(session_context),
            workflow=workflow,
        )
        if session_context is not None and workflow is not None
        else RecruiterAgent()
    )

    await session.start(room=ctx.room, agent=agent)

    if session_id:
        audio_recorder = SessionAudioRecorder(session, session_id=session_id)
        await audio_recorder.start()

    if workflow is not None:
        workflow.start_pacing(
            session,
            agent,
            ctx.room,
            started_wall_time=audio_recorder.started_wall_time if audio_recorder else None,
        )
        if recorder is not None:
            recorder.started_wall_time = workflow.started_wall_time

    if config.enable_thinking_audio and ctx.room.isconnected():
        background_audio = BackgroundAudioPlayer(
            thinking_sound=BuiltinAudioClip.KEYBOARD_TYPING,
        )
        await background_audio.start(room=ctx.room, agent_session=session)

    if session_context is not None:
        first_name = (
            session_context.candidate_name.strip().split()[0]
            if session_context.candidate_name.strip()
            else "there"
        )
        company_intro = (
            f" from {session_context.job_company}" if session_context.job_company else ""
        )
        first_topic = session_context.agenda.topics[0] if session_context.agenda.topics else None
        opening_prompt = (
            first_topic.guiding_questions[0]
            if first_topic and first_topic.guiding_questions
            else (
                "Could you give me a quick overview of your current work and what draws you to "
                f"this {session_context.job_title} role?"
            )
        )
        await session.generate_reply(
            instructions=(
                f"Open the interview in 1 to 2 brief, natural spoken sentences total. "
                f"Greet {first_name} as Alex{company_intro}, then ask this opening question: "
                f"{opening_prompt} "
                "Keep it crisp like a real interviewer — never say 'mock', 'practice', "
                "'screening simulation', or 'PrepAloud'."
            )
        )
    else:
        await session.generate_reply(
            instructions=(
                "Greet the candidate warmly as Alex in 1 to 2 brief spoken sentences and ask "
                "what role they're interviewing for today. Never say 'mock' or 'PrepAloud'."
            )
        )


def cli() -> None:
    agents.cli.run_app(server)


if __name__ == "__main__":
    cli()
