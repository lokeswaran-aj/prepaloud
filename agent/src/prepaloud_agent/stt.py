from __future__ import annotations

import logging
from dataclasses import replace
from typing import Any

from google.genai import types
from livekit import rtc
from livekit.agents import (
    DEFAULT_API_CONNECT_OPTIONS,
    NOT_GIVEN,
    APIConnectOptions,
    NotGivenOr,
    stt,
)
from livekit.agents.language import LanguageCode
from livekit.agents.utils import is_given
from livekit.plugins.google.beta import gemini_stt

from prepaloud_agent.config import AgentConfig

logger = logging.getLogger("prepaloud.stt")


class _FlushingRecognizeStream(gemini_stt.RecognizeStream):
    """Gemini Live STT stream that flushes on VAD/EOT and emits PREFLIGHT_TRANSCRIPT early."""

    def __init__(
        self,
        *,
        stt: gemini_stt.STT,
        opts: Any,
        conn_options: APIConnectOptions,
        preflight_on_flush: bool = True,
    ) -> None:
        super().__init__(stt=stt, opts=opts, conn_options=conn_options)
        self._preflight_on_flush = preflight_on_flush
        self._latest_interim = ""
        self._latest_interim_lang = LanguageCode(str(opts.language or "en-US"))

    def _send(
        self,
        event_type: stt.SpeechEventType,
        text: str,
        language: LanguageCode,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        if event_type == stt.SpeechEventType.INTERIM_TRANSCRIPT:
            self._latest_interim = text
            self._latest_interim_lang = language
        elif event_type == stt.SpeechEventType.FINAL_TRANSCRIPT:
            self._latest_interim = ""
        super()._send(event_type, text, language, metadata)

    async def _send_loop(self, session: Any) -> None:
        sample_rate = self._opts.sample_rate
        has_unflushed_audio = False

        async for data in self._input_ch:
            if isinstance(data, rtc.AudioFrame):
                pcm_data = data.data.tobytes()
                if pcm_data:
                    await session.send_realtime_input(
                        audio=types.Blob(
                            data=pcm_data,
                            mime_type=f"audio/pcm;rate={sample_rate}",
                        )
                    )
                    has_unflushed_audio = True
                    self._unreported_audio += data.duration
                    if self._unreported_audio >= gemini_stt.MAX_UNREPORTED_AUDIO:
                        self._report_usage()
            elif isinstance(data, self._FlushSentinel) and has_unflushed_audio:
                if self._preflight_on_flush and self._latest_interim:
                    self._send(
                        stt.SpeechEventType.PREFLIGHT_TRANSCRIPT,
                        self._latest_interim,
                        self._latest_interim_lang,
                    )
                    logger.debug(
                        "Emitted PREFLIGHT_TRANSCRIPT on VAD flush",
                        extra={"lk.pii.preflight": self._latest_interim},
                    )
                await session.send_realtime_input(audio_stream_end=True)
                has_unflushed_audio = False
                logger.debug("Sent audio_stream_end=True to Gemini Live STT on flush")


class FlushingGeminiSTT(gemini_stt.STT):
    """GeminiSTT subclass enabling LiveKit manual_flush + preflight overlap on VAD stop."""

    def __init__(self, *, preflight_on_flush: bool = True, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._preflight_on_flush = preflight_on_flush
        self._capabilities = replace(self._capabilities, manual_flush=True)

    def stream(
        self,
        *,
        language: NotGivenOr[str] = NOT_GIVEN,
        conn_options: APIConnectOptions = DEFAULT_API_CONNECT_OPTIONS,
    ) -> gemini_stt.RecognizeStream:
        opts = self._opts
        if is_given(language):
            opts = replace(self._opts, language=LanguageCode(language))
        return _FlushingRecognizeStream(
            stt=self,
            opts=opts,
            conn_options=conn_options,
            preflight_on_flush=self._preflight_on_flush,
        )


def create_gemini_stt(
    config: AgentConfig,
    *,
    custom_vocabulary: list[str] | None = None,
) -> gemini_stt.STT:
    """Create either FlushingGeminiSTT or stock GeminiSTT based on config."""
    if config.stt_flush_on_vad:
        return FlushingGeminiSTT(
            model=config.stt_model,
            language=config.stt_language,
            custom_vocabulary=custom_vocabulary,
            api_key=config.gemini_api_key,
            preflight_on_flush=config.stt_preflight_on_flush,
        )
    return gemini_stt.STT(
        model=config.stt_model,
        language=config.stt_language,
        custom_vocabulary=custom_vocabulary,
        api_key=config.gemini_api_key,
    )
