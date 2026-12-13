from __future__ import annotations

import logging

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
from livekit.plugins import google, silero

from prepaloud_agent.config import AgentConfig, load_agent_env
from prepaloud_agent.metrics import LatencyTracker
from prepaloud_agent.persona import SAMPLE_CUSTOM_VOCABULARY, RecruiterAgent
from prepaloud_agent.stt import create_gemini_stt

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


server = AgentServer()


def prewarm(proc: agents.JobProcess) -> None:
    try:
        min_silence = AgentConfig.from_env().vad_min_silence_duration
    except Exception:
        min_silence = 0.25
    proc.userdata["vad"] = load_vad(min_silence_duration=min_silence)


server.setup_fnc = prewarm


@server.rtc_session(agent_name="prepaloud-interviewer")
async def entrypoint(ctx: agents.JobContext) -> None:
    config = AgentConfig.from_env()
    logger.info(
        "Starting PrepAloud voice agent | stt=%s (%s, flush=%s, preflight=%s) "
        "| llm=%s (thinking=%s) | tts=%s (%s)",
        config.stt_model,
        config.stt_language,
        config.stt_flush_on_vad,
        config.stt_preflight_on_flush,
        config.llm_model,
        config.llm_thinking_level or "default",
        config.tts_model,
        config.tts_voice,
    )

    session = build_session(config, vad=ctx.proc.userdata.get("vad"))
    tracker = LatencyTracker(stt_flush_enabled=config.stt_flush_on_vad)
    tracker.attach(session)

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
            session.shutdown(drain=False)

    background_audio: BackgroundAudioPlayer | None = None

    async def _on_shutdown() -> None:
        if background_audio is not None:
            await background_audio.aclose()
        tracker.log_summary()

    ctx.add_shutdown_callback(_on_shutdown)

    await session.start(room=ctx.room, agent=RecruiterAgent())

    if config.enable_thinking_audio and ctx.room.isconnected():
        background_audio = BackgroundAudioPlayer(
            thinking_sound=BuiltinAudioClip.KEYBOARD_TYPING,
        )
        await background_audio.start(room=ctx.room, agent_session=session)

    await session.generate_reply(
        instructions=(
            "Greet the candidate warmly as Alex from PrepAloud, say you're excited to run a "
            "quick mock screening interview, and ask what role they're preparing for today."
        )
    )


def cli() -> None:
    agents.cli.run_app(server)


if __name__ == "__main__":
    cli()
