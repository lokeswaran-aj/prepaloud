"""Zero-overhead session audio recording with post-call mono MP3 encoding.

Captures both candidate (input) and interviewer (output) audio via LiveKit's
``io.AudioInput`` / ``io.AudioOutput`` wrapper chain without running any
real-time resampling, NumPy concatenation, or Opus encoding during the live
conversation. Raw int16 PCM spans are spooled sequentially to a temporary file
from a lightweight background writer thread, then mixed and encoded directly to
24 kHz mono MP3 in a single pass once the interview ends.
"""

from __future__ import annotations

import asyncio
import contextlib
import io
import logging
import math
import os
import queue
import struct
import tempfile
import threading
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

import av
import numpy as np
from livekit import rtc
from livekit.agents import AgentSession
from livekit.agents.voice import io as voice_io

logger = logging.getLogger("prepaloud.recording")

RECORDING_SAMPLE_RATE = 24_000
RECORDING_MP3_BIT_RATE = 48_000
MIN_VALID_MP3_BYTES = 512
MAX_RECORDING_DURATION_SEC = 1800.0  # 30-minute safety ceiling
ENCODE_CHUNK_SEC = 5.0
BYTES_PER_INT16_SAMPLE = 2

# Binary spool record header:
#   channel (uint8: 0=candidate, 1=agent)
#   start_offset_sec (float64: seconds relative to recording t0)
#   num_channels (uint16)
#   sample_rate (uint32)
#   byte_len (uint32)
_RECORD_HEADER = struct.Struct("<BdHII")


@dataclass(slots=True)
class _InputFrameItem:
    started_at: float
    sample_rate: int
    num_channels: int
    pcm_bytes: bytes


@dataclass(slots=True)
class _OutputSegmentItem:
    frames: list[tuple[int, int, bytes]]  # (sample_rate, num_channels, pcm_bytes)
    spans: list[tuple[float, float, float]]  # (started_at, offset_sec, duration_sec)


@dataclass(slots=True)
class _SpoolSpan:
    file_offset: int
    channel: int
    start_sec: float
    end_sec: float
    sample_rate: int
    num_channels: int
    byte_len: int


def _resample_mono_float32(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    """Anti-aliased mono float32 resampling via FFmpeg/PyAV."""
    if samples.size == 0 or src_rate == dst_rate:
        return samples.astype(np.float32, copy=False)

    resampler = av.AudioResampler(format="fltp", layout="mono", rate=dst_rate)
    in_frame = av.AudioFrame.from_ndarray(
        np.ascontiguousarray(samples, dtype=np.float32).reshape(1, -1),
        format="fltp",
        layout="mono",
    )
    in_frame.sample_rate = src_rate

    out_chunks: list[np.ndarray] = []
    for resampled in resampler.resample(in_frame):
        out_chunks.append(resampled.to_ndarray().reshape(-1))
    for resampled in resampler.resample(None):
        out_chunks.append(resampled.to_ndarray().reshape(-1))

    if not out_chunks:
        return np.empty(0, dtype=np.float32)
    return np.concatenate(out_chunks).astype(np.float32, copy=False)


def _soft_limit_sum(ch0: np.ndarray, ch1: np.ndarray) -> np.ndarray:
    """Sum two mono channels keeping 0 dB single-speaker loudness while soft-limiting barge-in."""
    summed = ch0 + ch1
    abs_s = np.abs(summed)
    return np.where(
        abs_s <= 0.9,
        summed,
        np.sign(summed) * (0.9 + 0.1 * np.tanh((abs_s - 0.9) * 10.0)),
    ).astype(np.float32, copy=False)


def _write_spool_record(
    fh: BinaryIO,
    *,
    channel: int,
    start_offset_sec: float,
    sample_rate: int,
    num_channels: int,
    pcm_bytes: bytes,
) -> None:
    if not pcm_bytes or sample_rate <= 0 or num_channels <= 0:
        return
    frame_stride = num_channels * BYTES_PER_INT16_SAMPLE
    usable_len = (len(pcm_bytes) // frame_stride) * frame_stride
    if usable_len <= 0:
        return
    fh.write(_RECORD_HEADER.pack(channel, start_offset_sec, num_channels, sample_rate, usable_len))
    fh.write(pcm_bytes[:usable_len] if usable_len != len(pcm_bytes) else pcm_bytes)


def _write_output_segment(
    fh: BinaryIO,
    *,
    t0: float,
    item: _OutputSegmentItem,
) -> None:
    """Slice played spans from a completed TTS segment and write them to the binary spool."""
    if not item.frames or not item.spans:
        return

    # Group frames into contiguous (sample_rate, num_channels) runs so even mixed-rate
    # segments slice accurately without allocating numpy arrays.
    runs: list[tuple[float, float, int, int, bytes]] = []
    run_start_sec = 0.0
    cur_rate, cur_ch = item.frames[0][0], item.frames[0][1]
    cur_parts: list[bytes] = []
    cur_bytes = 0

    def _flush_run() -> None:
        nonlocal run_start_sec, cur_parts, cur_bytes
        if not cur_parts or cur_rate <= 0 or cur_ch <= 0:
            cur_parts = []
            cur_bytes = 0
            return
        joined = b"".join(cur_parts)
        stride = cur_ch * BYTES_PER_INT16_SAMPLE
        samples = len(joined) // stride
        duration = samples / cur_rate
        runs.append((run_start_sec, run_start_sec + duration, cur_rate, cur_ch, joined))
        run_start_sec += duration
        cur_parts = []
        cur_bytes = 0

    for rate, channels, data in item.frames:
        if rate != cur_rate or channels != cur_ch:
            _flush_run()
            cur_rate, cur_ch = rate, channels
        cur_parts.append(data)
        cur_bytes += len(data)
    _flush_run()

    for started_at, offset_sec, duration_sec in item.spans:
        if duration_sec <= 0:
            continue
        span_lo = max(0.0, offset_sec)
        span_hi = span_lo + duration_sec
        for run_lo, run_hi, rate, channels, pcm in runs:
            ov_lo = max(span_lo, run_lo)
            ov_hi = min(span_hi, run_hi)
            if ov_hi <= ov_lo:
                continue
            stride = channels * BYTES_PER_INT16_SAMPLE
            byte_lo = round((ov_lo - run_lo) * rate) * stride
            byte_hi = min(round((ov_hi - run_lo) * rate) * stride, len(pcm))
            if byte_hi <= byte_lo:
                continue
            slice_started_at = started_at + (ov_lo - span_lo)
            _write_spool_record(
                fh,
                channel=1,
                start_offset_sec=slice_started_at - t0,
                sample_rate=rate,
                num_channels=channels,
                pcm_bytes=pcm[byte_lo:byte_hi],
            )


def encode_spool_to_mono_mp3(
    spool_path: Path,
    *,
    sample_rate: int = RECORDING_SAMPLE_RATE,
    bit_rate: int = RECORDING_MP3_BIT_RATE,
) -> bytes:
    """Mix raw PCM spool spans onto an absolute timeline and encode directly to mono MP3."""
    if not spool_path.exists() or spool_path.stat().st_size < _RECORD_HEADER.size:
        return b""

    spans: list[_SpoolSpan] = []
    max_end_sec = 0.0

    with spool_path.open("rb") as fh:
        file_size = spool_path.stat().st_size
        while fh.tell() + _RECORD_HEADER.size <= file_size:
            header_bytes = fh.read(_RECORD_HEADER.size)
            if len(header_bytes) < _RECORD_HEADER.size:
                break
            channel, start_sec, num_channels, src_rate, byte_len = _RECORD_HEADER.unpack(
                header_bytes
            )
            data_offset = fh.tell()
            if data_offset + byte_len > file_size:
                break
            fh.seek(byte_len, os.SEEK_CUR)

            if src_rate <= 0 or num_channels <= 0 or byte_len <= 0:
                continue
            stride = num_channels * BYTES_PER_INT16_SAMPLE
            num_frames = byte_len // stride
            if num_frames <= 0:
                continue

            duration_sec = num_frames / src_rate
            end_sec = start_sec + duration_sec
            if end_sec <= 0.0 or start_sec >= MAX_RECORDING_DURATION_SEC:
                continue

            clamped_end = min(end_sec, MAX_RECORDING_DURATION_SEC)
            spans.append(
                _SpoolSpan(
                    file_offset=data_offset,
                    channel=0 if channel == 0 else 1,
                    start_sec=start_sec,
                    end_sec=end_sec,
                    sample_rate=src_rate,
                    num_channels=num_channels,
                    byte_len=num_frames * stride,
                )
            )
            if clamped_end > max_end_sec:
                max_end_sec = clamped_end

        if not spans or max_end_sec <= 0.0:
            return b""

        total_samples = min(
            int(math.ceil(max_end_sec * sample_rate)),
            int(MAX_RECORDING_DURATION_SEC * sample_rate),
        )
        if total_samples <= 0:
            return b""

        chunk_samples = max(sample_rate, int(ENCODE_CHUNK_SEC * sample_rate))
        out_buf = io.BytesIO()

        with av.open(out_buf, mode="w", format="mp3") as out:
            out_stream = out.add_stream("libmp3lame", rate=sample_rate, layout="mono")
            out_stream.codec_context.bit_rate = bit_rate

            # Sort spans by start time so each chunk window only inspects overlapping spans.
            spans.sort(key=lambda s: s.start_sec)
            active_start_idx = 0

            for win_start_sample in range(0, total_samples, chunk_samples):
                win_len = min(chunk_samples, total_samples - win_start_sample)
                win_start_sec = win_start_sample / sample_rate
                win_end_sec = (win_start_sample + win_len) / sample_rate

                while (
                    active_start_idx < len(spans)
                    and spans[active_start_idx].end_sec <= win_start_sec
                ):
                    active_start_idx += 1

                ch0 = np.zeros(win_len, dtype=np.float32)
                ch1 = np.zeros(win_len, dtype=np.float32)

                for idx in range(active_start_idx, len(spans)):
                    span = spans[idx]
                    if span.start_sec >= win_end_sec:
                        break
                    if span.end_sec <= win_start_sec:
                        continue

                    ov_start_sec = max(span.start_sec, win_start_sec)
                    ov_end_sec = min(span.end_sec, win_end_sec)
                    if ov_end_sec <= ov_start_sec:
                        continue

                    stride = span.num_channels * BYTES_PER_INT16_SAMPLE
                    src_frame_lo = max(
                        0, int(math.floor((ov_start_sec - span.start_sec) * span.sample_rate))
                    )
                    src_frame_hi = min(
                        span.byte_len // stride,
                        int(math.ceil((ov_end_sec - span.start_sec) * span.sample_rate)),
                    )
                    if src_frame_hi <= src_frame_lo:
                        continue

                    fh.seek(span.file_offset + src_frame_lo * stride, os.SEEK_SET)
                    raw = fh.read((src_frame_hi - src_frame_lo) * stride)
                    if not raw:
                        continue

                    pcm_i16 = np.frombuffer(raw, dtype="<i2")
                    if span.num_channels > 1:
                        usable = (pcm_i16.size // span.num_channels) * span.num_channels
                        if usable <= 0:
                            continue
                        mono = (
                            pcm_i16[:usable]
                            .reshape(-1, span.num_channels)
                            .astype(np.float32)
                            .mean(axis=1)
                            / 32768.0
                        )
                    else:
                        mono = pcm_i16.astype(np.float32) / 32768.0

                    resampled = _resample_mono_float32(mono, span.sample_rate, sample_rate)
                    if resampled.size == 0:
                        continue

                    actual_slice_start_sec = span.start_sec + (src_frame_lo / span.sample_rate)
                    dst_offset = round(actual_slice_start_sec * sample_rate) - win_start_sample

                    src_clip_lo = 0
                    if dst_offset < 0:
                        src_clip_lo = -dst_offset
                        dst_offset = 0

                    copy_len = min(resampled.size - src_clip_lo, win_len - dst_offset)
                    if copy_len <= 0:
                        continue

                    target = ch0 if span.channel == 0 else ch1
                    target[dst_offset : dst_offset + copy_len] += resampled[
                        src_clip_lo : src_clip_lo + copy_len
                    ]

                mixed = _soft_limit_sum(ch0, ch1)
                mono_frame = av.AudioFrame.from_ndarray(
                    mixed.reshape(1, -1),
                    format="fltp",
                    layout="mono",
                )
                mono_frame.sample_rate = sample_rate
                for pkt in out_stream.encode(mono_frame):
                    out.mux(pkt)

            for pkt in out_stream.encode(None):
                out.mux(pkt)

    data = out_buf.getvalue()
    return data if len(data) >= MIN_VALID_MP3_BYTES else b""


class _SpoolAudioInput(voice_io.AudioInput):
    """Lightweight AudioInput tap that queues raw PCM bytes without touching numpy or codecs."""

    def __init__(self, *, recorder: SessionAudioRecorder, source: voice_io.AudioInput) -> None:
        super().__init__(label="PrepaloudSpoolRecorder", source=source)
        self._recorder = recorder
        self._source = source

    def __aiter__(self) -> AsyncIterator[rtc.AudioFrame]:
        return self

    async def __anext__(self) -> rtc.AudioFrame:
        frame = await self._source.__anext__()
        if self._recorder.recording:
            self._recorder._enqueue_input(time.time() - frame.duration, frame)
        return frame


class _SpoolAudioOutput(voice_io.AudioOutput):
    """Lightweight AudioOutput tap that forwards audio first and records O(1) playback spans."""

    def __init__(
        self,
        *,
        recorder: SessionAudioRecorder,
        audio_output: voice_io.AudioOutput | None = None,
    ) -> None:
        super().__init__(
            label="PrepaloudSpoolRecorder",
            next_in_chain=audio_output,
            capabilities=voice_io.AudioOutputCapabilities(pause=True),
        )
        self._recorder = recorder
        self._acc: list[tuple[int, int, bytes]] = []
        self._spans: list[tuple[float, float, float]] = []
        self._started_at: float | None = None

    @property
    def sample_rate(self) -> int | None:
        if self._sample_rate is not None:
            return self._sample_rate
        return self.next_in_chain.sample_rate if self.next_in_chain else None

    async def capture_frame(self, frame: rtc.AudioFrame) -> None:
        # Forward downstream first so audio playout latency is unaffected.
        if self.next_in_chain:
            await self.next_in_chain.capture_frame(frame)

        await super().capture_frame(frame)

        if self._recorder.recording:
            self._acc.append((frame.sample_rate, frame.num_channels, bytes(frame.data)))

    def on_playback_started(self, *, created_at: float) -> None:
        super().on_playback_started(created_at=created_at)
        if self._started_at is None:
            self._started_at = created_at

    def on_playback_progressed(self, *, started_at: float, offset: float, duration: float) -> None:
        super().on_playback_progressed(started_at=started_at, offset=offset, duration=duration)
        if self._recorder.recording and duration > 0:
            self._spans.append((started_at, offset, duration))

    def on_playback_finished(
        self,
        *,
        playback_position: float,
        interrupted: bool,
        synchronized_transcript: str | None = None,
    ) -> None:
        super().on_playback_finished(
            playback_position=playback_position,
            interrupted=interrupted,
            synchronized_transcript=synchronized_transcript,
        )

        if self._recorder.recording and self._acc:
            if self._spans:
                spans = self._spans
            elif playback_position > 0:
                fallback_start = (
                    self._started_at
                    if self._started_at is not None
                    else time.time() - playback_position
                )
                spans = [(fallback_start, 0.0, playback_position)]
            else:
                spans = []

            if spans:
                self._recorder._enqueue_output(self._acc, spans)

        self._acc = []
        self._spans = []
        self._started_at = None

    def flush_inflight(self) -> None:
        """Persist any already-played spans if the session closed mid-utterance."""
        if self._acc and self._spans:
            self._recorder._enqueue_output(self._acc, self._spans)
        self._acc = []
        self._spans = []
        self._started_at = None

    def flush(self) -> None:
        super().flush()
        if self.next_in_chain:
            self.next_in_chain.flush()

    def clear_buffer(self) -> None:
        if self.next_in_chain:
            self.next_in_chain.clear_buffer()


class SessionAudioRecorder:
    """Zero-overhead live PCM spooler + post-call single-pass mono MP3 encoder."""

    def __init__(self, session: AgentSession, *, session_id: str) -> None:
        self._session = session
        self._session_id = session_id
        self._tmp_dir: tempfile.TemporaryDirectory[str] | None = None
        self._spool_path: Path | None = None
        self._queue: queue.SimpleQueue[_InputFrameItem | _OutputSegmentItem | None] = (
            queue.SimpleQueue()
        )
        self._writer_thread: threading.Thread | None = None
        self._out_tap: _SpoolAudioOutput | None = None
        self._t0: float | None = None
        self._started = False
        self._recording = False
        self._finalized = False

    @property
    def recording(self) -> bool:
        return self._recording

    @property
    def started_wall_time(self) -> float | None:
        return self._t0

    def _enqueue_input(self, started_at: float, frame: rtc.AudioFrame) -> None:
        if not self._recording:
            return
        self._queue.put(
            _InputFrameItem(
                started_at=started_at,
                sample_rate=frame.sample_rate,
                num_channels=frame.num_channels,
                pcm_bytes=bytes(frame.data),
            )
        )

    def _enqueue_output(
        self,
        frames: list[tuple[int, int, bytes]],
        spans: list[tuple[float, float, float]],
    ) -> None:
        if not self._recording:
            return
        self._queue.put(_OutputSegmentItem(frames=frames, spans=spans))

    def _run_writer(self, spool_path: Path, t0: float) -> None:
        in_parts: list[bytes] = []
        in_start_at: float | None = None
        in_rate = 0
        in_ch = 0
        in_frames = 0

        def _flush_input(fh: BinaryIO) -> None:
            nonlocal in_parts, in_start_at, in_rate, in_ch, in_frames
            if in_parts and in_start_at is not None and in_rate > 0 and in_ch > 0:
                _write_spool_record(
                    fh,
                    channel=0,
                    start_offset_sec=in_start_at - t0,
                    sample_rate=in_rate,
                    num_channels=in_ch,
                    pcm_bytes=b"".join(in_parts),
                )
            in_parts = []
            in_start_at = None
            in_rate = 0
            in_ch = 0
            in_frames = 0

        try:
            with spool_path.open("wb", buffering=65536) as fh:
                while True:
                    item = self._queue.get()
                    if item is None:
                        _flush_input(fh)
                        break
                    if isinstance(item, _InputFrameItem):
                        stride = max(1, item.num_channels * BYTES_PER_INT16_SAMPLE)
                        n_frames = len(item.pcm_bytes) // stride
                        if n_frames <= 0 or item.sample_rate <= 0:
                            continue

                        expected_next = (
                            None
                            if in_start_at is None or in_rate <= 0
                            else in_start_at + (in_frames / in_rate)
                        )
                        contiguous = (
                            expected_next is not None
                            and item.sample_rate == in_rate
                            and item.num_channels == in_ch
                            and abs(item.started_at - expected_next) <= 0.1
                            and (in_frames / in_rate) < 2.0
                        )
                        if not contiguous:
                            _flush_input(fh)
                            in_start_at = item.started_at
                            in_rate = item.sample_rate
                            in_ch = item.num_channels

                        in_parts.append(item.pcm_bytes)
                        in_frames += n_frames
                    else:
                        _write_output_segment(fh, t0=t0, item=item)
        except Exception:
            logger.exception("Spool writer thread failed for session=%s", self._session_id)

    async def start(self) -> bool:
        """Attach lightweight PCM taps to session audio I/O and start spool writer thread."""
        if self._started:
            return True

        audio_in = self._session.input.audio
        audio_out = self._session.output.audio
        if audio_in is None or audio_out is None:
            logger.info(
                "Skipping audio recording for session=%s (audio I/O not attached)",
                self._session_id,
            )
            return False

        try:
            self._tmp_dir = tempfile.TemporaryDirectory(prefix="prepaloud-rec-")
            self._spool_path = Path(self._tmp_dir.name) / f"{self._session_id}.pcmspool"
            self._t0 = time.time()
            self._recording = True
            self._started = True

            self._writer_thread = threading.Thread(
                target=self._run_writer,
                args=(self._spool_path, self._t0),
                daemon=True,
                name=f"prepaloud-spool-{self._session_id[:8]}",
            )
            self._writer_thread.start()

            out_tap = _SpoolAudioOutput(recorder=self, audio_output=audio_out)
            self._out_tap = out_tap
            self._session.input.audio = _SpoolAudioInput(recorder=self, source=audio_in)
            self._session.output.audio = out_tap

            logger.info(
                "Started zero-overhead session audio spool for session=%s", self._session_id
            )
            return True
        except Exception:
            logger.exception("Failed to start session audio recording; continuing without audio")
            self._recording = False
            self._started = False
            self._session.input.audio = audio_in
            self._session.output.audio = audio_out
            if self._writer_thread is not None:
                self._queue.put(None)
                self._writer_thread.join(timeout=2.0)
                self._writer_thread = None
            self._cleanup_tmp()
            return False

    async def finalize(self) -> bytes | None:
        """Flush raw PCM spool, encode directly to mono MP3 off the event loop, and clean up."""
        if self._finalized:
            return None
        self._finalized = True

        try:
            if not self._started or self._spool_path is None:
                return None

            if self._out_tap is not None:
                self._out_tap.flush_inflight()

            self._recording = False
            self._queue.put(None)
            if self._writer_thread is not None:
                await asyncio.to_thread(self._writer_thread.join, 5.0)
                self._writer_thread = None

            spool_path = self._spool_path
            mp3_bytes = await asyncio.to_thread(encode_spool_to_mono_mp3, spool_path)
            if not mp3_bytes:
                logger.info("Audio recording was empty for session=%s", self._session_id)
                return None

            logger.info(
                "Finalized audio recording for session=%s (%d bytes MP3)",
                self._session_id,
                len(mp3_bytes),
            )
            return mp3_bytes
        except Exception:
            logger.exception("Failed to finalize audio recording for session=%s", self._session_id)
            return None
        finally:
            self._cleanup_tmp()

    def _cleanup_tmp(self) -> None:
        if self._tmp_dir is not None:
            with contextlib.suppress(Exception):
                self._tmp_dir.cleanup()
            self._tmp_dir = None
        self._spool_path = None
