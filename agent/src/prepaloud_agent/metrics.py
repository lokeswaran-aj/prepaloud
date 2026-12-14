from __future__ import annotations

import logging
import statistics
import time
from dataclasses import dataclass, field

from livekit.agents import (
    AgentSession,
    AgentStateChangedEvent,
    ConversationItemAddedEvent,
    SessionUsageUpdatedEvent,
    UserStateChangedEvent,
    llm,
    metrics,
)

logger = logging.getLogger("prepaloud.latency")


@dataclass
class TurnLatencyRecord:
    turn_index: int
    vad_to_audio_ms: float | None = None
    e2e_latency_ms: float | None = None
    eou_delay_ms: float | None = None
    stt_delay_ms: float | None = None
    llm_ttft_ms: float | None = None
    tts_ttfb_ms: float | None = None


@dataclass
class _PendingUserMetrics:
    eou_delay_ms: float | None = None
    stt_delay_ms: float | None = None
    vad_to_audio_ms: float | None = None


@dataclass
class LatencyTracker:
    """Tracks per-turn latency via ChatMessage.metrics and session_usage_updated."""

    stt_flush_enabled: bool
    turns: list[TurnLatencyRecord] = field(default_factory=list)
    latest_usage: metrics.AgentSessionUsage | None = None
    _user_stopped_at: float | None = None
    _saw_user_turn: bool = False
    _pending: _PendingUserMetrics = field(default_factory=_PendingUserMetrics)

    def attach(self, session: AgentSession) -> None:
        @session.on("user_state_changed")
        def _on_user_state_changed(ev: UserStateChangedEvent) -> None:
            self.on_user_state_changed(ev.old_state, ev.new_state)

        @session.on("agent_state_changed")
        def _on_agent_state_changed(ev: AgentStateChangedEvent) -> None:
            self.on_agent_state_changed(ev.new_state)

        @session.on("conversation_item_added")
        def _on_conversation_item_added(ev: ConversationItemAddedEvent) -> None:
            if isinstance(ev.item, llm.ChatMessage):
                self.on_chat_message(ev.item)

        @session.on("session_usage_updated")
        def _on_usage_updated(ev: SessionUsageUpdatedEvent) -> None:
            self.latest_usage = ev.usage

    def on_user_state_changed(
        self, old_state: str, new_state: str, *, now: float | None = None
    ) -> None:
        ts = time.perf_counter() if now is None else now
        if old_state == "speaking" and new_state != "speaking":
            self._user_stopped_at = ts
            self._pending.vad_to_audio_ms = None
        elif new_state == "speaking":
            # User started speaking again before the agent replied; reset timer.
            self._user_stopped_at = None

    def on_agent_state_changed(self, new_state: str, *, now: float | None = None) -> float | None:
        if new_state != "speaking" or self._user_stopped_at is None:
            return None

        ts = time.perf_counter() if now is None else now
        total_ms = (ts - self._user_stopped_at) * 1000.0
        self._user_stopped_at = None
        self._pending.vad_to_audio_ms = total_ms
        return total_ms

    def on_chat_message(self, message: llm.ChatMessage) -> TurnLatencyRecord | None:
        report = message.metrics

        if message.role == "user":
            self._saw_user_turn = True
            self._pending.eou_delay_ms = _sec_to_ms(report.get("end_of_turn_delay"))
            self._pending.stt_delay_ms = _sec_to_ms(report.get("transcription_delay"))
            return None

        if message.role != "assistant" or not self._saw_user_turn:
            # Ignore opening greeting before any user turn.
            return None

        record = TurnLatencyRecord(
            turn_index=len(self.turns) + 1,
            vad_to_audio_ms=self._pending.vad_to_audio_ms,
            e2e_latency_ms=_sec_to_ms(report.get("e2e_latency")),
            eou_delay_ms=self._pending.eou_delay_ms,
            stt_delay_ms=self._pending.stt_delay_ms,
            llm_ttft_ms=_sec_to_ms(report.get("llm_node_ttft")),
            tts_ttfb_ms=_sec_to_ms(report.get("tts_node_ttfb")),
        )
        self.turns.append(record)
        self._saw_user_turn = False
        self._pending = _PendingUserMetrics()

        logger.info(
            "[latency] turn=%d e2e=%s vad_to_audio=%s | eou=%s stt=%s "
            "| llm_ttft=%s | tts_ttfb=%s | stt_flush=%s",
            record.turn_index,
            _fmt_ms(record.e2e_latency_ms),
            _fmt_ms(record.vad_to_audio_ms),
            _fmt_ms(record.eou_delay_ms),
            _fmt_ms(record.stt_delay_ms),
            _fmt_ms(record.llm_ttft_ms),
            _fmt_ms(record.tts_ttfb_ms),
            "on" if self.stt_flush_enabled else "off",
        )
        return record

    def to_usage_payload(self) -> dict[str, object]:
        totals = [
            t.e2e_latency_ms if t.e2e_latency_ms is not None else t.vad_to_audio_ms
            for t in self.turns
        ]
        measured = [v for v in totals if v is not None]

        llm_input = 0
        llm_output = 0
        tts_chars = 0
        tts_audio = 0.0
        stt_audio = 0.0

        if self.latest_usage is not None:
            for item in self.latest_usage.model_usage:
                if isinstance(item, metrics.LLMModelUsage):
                    llm_input += int(item.input_tokens)
                    llm_output += int(item.output_tokens)
                elif isinstance(item, metrics.TTSModelUsage):
                    tts_chars += int(item.characters_count)
                    tts_audio += float(item.audio_duration)
                elif isinstance(item, metrics.STTModelUsage):
                    stt_audio += float(item.audio_duration)

        return {
            "turnCount": len(self.turns),
            "e2eLatencyP50Ms": round(statistics.median(measured), 1) if measured else None,
            "e2eLatencyMeanMs": round(statistics.fmean(measured), 1) if measured else None,
            "llmInputTokens": llm_input,
            "llmOutputTokens": llm_output,
            "ttsCharacters": tts_chars,
            "ttsAudioSeconds": round(tts_audio, 2),
            "sttAudioSeconds": round(stt_audio, 2),
        }

    def log_summary(self) -> None:
        totals = [
            t.e2e_latency_ms if t.e2e_latency_ms is not None else t.vad_to_audio_ms
            for t in self.turns
        ]
        measured = [v for v in totals if v is not None]
        if measured:
            p50 = statistics.median(measured)
            mean = statistics.fmean(measured)
            logger.info(
                "[latency-summary] turns=%d stt_flush=%s | "
                "e2e: min=%.0fms p50=%.0fms mean=%.0fms max=%.0fms",
                len(measured),
                "on" if self.stt_flush_enabled else "off",
                min(measured),
                p50,
                mean,
                max(measured),
            )
        else:
            logger.info("[latency-summary] turns=0 (no completed user turns)")

        if self.latest_usage is not None:
            logger.info("[usage-summary] %s", self.latest_usage)


def _sec_to_ms(value: float | None) -> float | None:
    return value * 1000.0 if value is not None else None


def _fmt_ms(value: float | None) -> str:
    return f"{value:.0f}ms" if value is not None else "n/a"
