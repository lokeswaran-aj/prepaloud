"""Session audio recording using LiveKit RecorderIO + mono MP3 export via PyAV."""

from __future__ import annotations

import asyncio
import contextlib
import io
import logging
import tempfile
from pathlib import Path

import av
import numpy as np
from livekit.agents import AgentSession
from livekit.agents.voice.recorder_io import RecorderIO

logger = logging.getLogger("prepaloud.recording")

RECORDING_SAMPLE_RATE = 24_000
RECORDING_OPUS_BIT_RATE = 48_000
RECORDING_MP3_BIT_RATE = 48_000
MIN_VALID_MP3_BYTES = 512


def transcode_ogg_to_mono_mp3(
    ogg_path: Path,
    *,
    sample_rate: int = RECORDING_SAMPLE_RATE,
    bit_rate: int = RECORDING_MP3_BIT_RATE,
) -> bytes:
    """Downmix RecorderIO's stereo Ogg Opus track (L=candidate, R=agent) into a
    full-volume mono MP3 byte buffer suitable for instant browser Range playback."""
    if not ogg_path.exists() or ogg_path.stat().st_size == 0:
        return b""

    out_buf = io.BytesIO()
    in_resampler = av.AudioResampler(format="fltp", layout="stereo", rate=sample_rate)

    with (
        av.open(str(ogg_path), mode="r") as inp,
        av.open(out_buf, mode="w", format="mp3") as out,
    ):
        if not inp.streams.audio:
            return b""

        out_stream = out.add_stream("libmp3lame", rate=sample_rate, layout="mono")
        out_stream.codec_context.bit_rate = bit_rate

        def _encode_stereo_frame(stereo_frame: av.AudioFrame) -> None:
            arr = stereo_frame.to_ndarray()
            if arr.ndim == 2 and arr.shape[0] >= 2:
                # Sum L + R so single-speaker turns keep full 0 dB loudness, and soft-limit
                # overlapping barge-in peaks above 0.9 to avoid harsh digital clipping.
                summed = arr[0] + arr[1]
                abs_s = np.abs(summed)
                mono = np.where(
                    abs_s <= 0.9,
                    summed,
                    np.sign(summed) * (0.9 + 0.1 * np.tanh((abs_s - 0.9) * 10.0)),
                ).astype(np.float32, copy=False)
            elif arr.ndim == 2:
                mono = arr[0].astype(np.float32, copy=False)
            else:
                mono = arr.astype(np.float32, copy=False)

            if mono.size == 0:
                return

            mono_frame = av.AudioFrame.from_ndarray(
                mono.reshape(1, -1),
                format="fltp",
                layout="mono",
            )
            mono_frame.sample_rate = sample_rate
            for pkt in out_stream.encode(mono_frame):
                out.mux(pkt)

        for frame in inp.decode(audio=0):
            for resampled in in_resampler.resample(frame):
                _encode_stereo_frame(resampled)

        for resampled in in_resampler.resample(None):
            _encode_stereo_frame(resampled)

        for pkt in out_stream.encode(None):
            out.mux(pkt)

    data = out_buf.getvalue()
    return data if len(data) >= MIN_VALID_MP3_BYTES else b""


class SessionAudioRecorder:
    """Wraps LiveKit's RecorderIO for a single interview session and exports mono MP3."""

    def __init__(self, session: AgentSession, *, session_id: str) -> None:
        self._session = session
        self._session_id = session_id
        self._recorder_io: RecorderIO | None = None
        self._tmp_dir: tempfile.TemporaryDirectory[str] | None = None
        self._ogg_path: Path | None = None
        self._started = False
        self._finalized = False

    @property
    def started_wall_time(self) -> float | None:
        if self._recorder_io is None:
            return None
        return self._recorder_io.recording_started_at

    async def start(self) -> bool:
        """Attach to session audio I/O and start background Ogg Opus recording."""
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
            self._ogg_path = Path(self._tmp_dir.name) / f"{self._session_id}.ogg"

            recorder_io = RecorderIO(
                agent_session=self._session,
                sample_rate=RECORDING_SAMPLE_RATE,
                bit_rate=RECORDING_OPUS_BIT_RATE,
                constant_bit_rate=True,
            )
            self._session.input.audio = recorder_io.record_input(audio_in)
            self._session.output.audio = recorder_io.record_output(audio_out)
            await recorder_io.start(output_path=self._ogg_path)

            self._recorder_io = recorder_io
            self._started = True
            logger.info("Started session audio recording for session=%s", self._session_id)
            return True
        except Exception:
            logger.exception("Failed to start session audio recording; continuing without audio")
            self._session.input.audio = audio_in
            self._session.output.audio = audio_out
            self._cleanup_tmp()
            return False

    async def finalize(self) -> bytes | None:
        """Flush RecorderIO, transcode to mono MP3 off the event loop, and clean temp files."""
        if self._finalized:
            return None
        self._finalized = True

        try:
            if not self._started or self._recorder_io is None or self._ogg_path is None:
                return None

            await self._recorder_io.aclose()
            ogg_path = self._ogg_path
            mp3_bytes = await asyncio.to_thread(transcode_ogg_to_mono_mp3, ogg_path)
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
        self._ogg_path = None
