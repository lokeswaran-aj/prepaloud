"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Mic,
  MicOff,
  Volume2,
} from "lucide-react";
import { cn } from "@/lib/cn";

interface AudioDeviceCheckProps {
  compact?: boolean;
  onReadyChange?: (ready: boolean) => void;
  onDevicesChange?: (devices: {
    micDeviceId: string;
    speakerDeviceId: string;
  }) => void;
}

const METER_BAR_COUNT = 12;

export function AudioDeviceCheck({
  compact = false,
  onReadyChange,
  onDevicesChange,
}: AudioDeviceCheckProps) {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState<string>("");
  const [selectedSpeaker, setSelectedSpeaker] = useState<string>("");
  const [micStatus, setMicStatus] = useState<
    "idle" | "checking" | "active" | "denied" | "unsupported"
  >("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inputLevel, setInputLevel] = useState<number>(0);
  const [speakerFeedback, setSpeakerFeedback] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopMicStream = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close();
      audioContextRef.current = null;
    }
    setInputLevel(0);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === "audioinput");
    const audioOutputs = devices.filter((d) => d.kind === "audiooutput");
    setMics(audioInputs);
    setSpeakers(audioOutputs);
    setSelectedMic((prev) => prev || audioInputs[0]?.deviceId || "");
    setSelectedSpeaker((prev) => prev || audioOutputs[0]?.deviceId || "");
  }, []);

  const startMicTest = useCallback(
    async (deviceId?: string) => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setMicStatus("unsupported");
        setErrorMessage("This browser does not expose microphone access.");
        onReadyChange?.(false);
        return;
      }

      stopMicStream();
      setMicStatus("checking");
      setErrorMessage(null);

      try {
        const audioConstraint: MediaTrackConstraints | boolean = deviceId
          ? { deviceId: { exact: deviceId } }
          : true;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
        });
        streamRef.current = stream;
        await refreshDevices();

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const ctx = new AudioCtx();
        audioContextRef.current = ctx;

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sumSquares = 0;
          for (let i = 0; i < data.length; i++) {
            const normalized = (data[i] - 128) / 128;
            sumSquares += normalized * normalized;
          }
          const rms = Math.sqrt(sumSquares / data.length);
          const scaled = Math.min(1, rms * 4.5);
          setInputLevel(scaled);
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();

        setMicStatus("active");
        onReadyChange?.(true);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Microphone permission was denied.";
        setMicStatus("denied");
        setErrorMessage(message);
        onReadyChange?.(false);
      }
    },
    [onReadyChange, refreshDevices, stopMicStream],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadDevices() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.enumerateDevices
      ) {
        return;
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (cancelled) return;
      const audioInputs = devices.filter((d) => d.kind === "audioinput");
      const audioOutputs = devices.filter((d) => d.kind === "audiooutput");
      setMics(audioInputs);
      setSpeakers(audioOutputs);
      setSelectedMic((prev) => prev || audioInputs[0]?.deviceId || "");
      setSelectedSpeaker((prev) => prev || audioOutputs[0]?.deviceId || "");
    }

    const mediaDevices =
      typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;

    void loadDevices();
    mediaDevices?.addEventListener?.("devicechange", loadDevices);

    return () => {
      cancelled = true;
      mediaDevices?.removeEventListener?.("devicechange", loadDevices);
      stopMicStream();
    };
  }, [stopMicStream]);

  useEffect(() => {
    onDevicesChange?.({
      micDeviceId: selectedMic,
      speakerDeviceId: selectedSpeaker,
    });
  }, [onDevicesChange, selectedMic, selectedSpeaker]);

  function handleTestSpeaker() {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.14);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);

      setTimeout(() => {
        void ctx.close();
      }, 450);

      setSpeakerFeedback("Chime played");
      setTimeout(() => setSpeakerFeedback(null), 2200);
    } catch {
      setSpeakerFeedback("Unable to play test chime");
      setTimeout(() => setSpeakerFeedback(null), 2200);
    }
  }

  const litBars = Math.round(inputLevel * METER_BAR_COUNT);

  return (
    <div
      className={cn(
        "rounded-xl border border-rule bg-surface",
        compact ? "p-4 sm:p-5" : "p-5 sm:p-6",
      )}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="audio-mic-select"
            className="text-xs font-semibold text-ink"
          >
            Microphone
          </label>
          <div className="relative">
            <select
              id="audio-mic-select"
              value={selectedMic}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedMic(nextId);
                if (micStatus === "active") {
                  void startMicTest(nextId);
                }
              }}
              className="h-9 w-full cursor-pointer appearance-none rounded-lg border border-rule bg-surface-subtle pr-9 pl-3 text-xs text-ink outline-none focus:border-ink"
            >
              {mics.length === 0 ? (
                <option value="">System default microphone</option>
              ) : (
                mics.map((device, index) => (
                  <option key={device.deviceId || index} value={device.deviceId}>
                    {device.label || `Microphone ${index + 1}`}
                  </option>
                ))
              )}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="audio-speaker-select"
            className="text-xs font-semibold text-ink"
          >
            Speaker output
          </label>
          <div className="relative">
            <select
              id="audio-speaker-select"
              value={selectedSpeaker}
              onChange={(e) => setSelectedSpeaker(e.target.value)}
              className="h-9 w-full cursor-pointer appearance-none rounded-lg border border-rule bg-surface-subtle pr-9 pl-3 text-xs text-ink outline-none focus:border-ink"
            >
              {speakers.length === 0 ? (
                <option value="">System default speaker</option>
              ) : (
                speakers.map((device, index) => (
                  <option key={device.deviceId || index} value={device.deviceId}>
                    {device.label || `Speaker ${index + 1}`}
                  </option>
                ))
              )}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Live input level meter */}
      <div className="mt-5 rounded-xl border border-rule bg-surface-subtle p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink-muted">
            Microphone input level
          </span>
          {micStatus === "active" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              Mic live — speak to test
            </span>
          ) : micStatus === "denied" || micStatus === "unsupported" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-ink/12 px-2.5 py-0.5 text-[11px] font-semibold text-danger-ink">
              <AlertCircle className="size-3.5" aria-hidden="true" />
              Mic unavailable
            </span>
          ) : (
            <span className="text-[11px] text-ink-muted">Not tested yet</span>
          )}
        </div>

        <div
          aria-hidden="true"
          className="mt-3 flex items-center gap-1.5"
        >
          {Array.from({ length: METER_BAR_COUNT }).map((_, index) => {
            const isLit = micStatus === "active" && index < Math.max(1, litBars);
            const isHigh = index >= METER_BAR_COUNT - 3;
            return (
              <span
                key={index}
                className={cn(
                  "h-2.5 flex-1 rounded-xs transition-colors duration-75",
                  isLit
                    ? isHigh
                      ? "bg-signal"
                      : "bg-emerald-600 dark:bg-emerald-400"
                    : "bg-rule",
                )}
              />
            );
          })}
        </div>

        {errorMessage ? (
          <p className="mt-2.5 text-xs text-danger-ink">{errorMessage}</p>
        ) : null}

        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          {micStatus === "active" ? (
            <button
              type="button"
              onClick={() => {
                stopMicStream();
                setMicStatus("idle");
                onReadyChange?.(false);
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
            >
              <MicOff className="size-3.5" aria-hidden="true" />
              <span>Stop mic test</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startMicTest(selectedMic || undefined)}
              disabled={micStatus === "checking"}
              className="button--brand inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-60"
            >
              <Mic className="size-3.5" aria-hidden="true" />
              <span>
                {micStatus === "checking" ? "Requesting access…" : "Test microphone"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleTestSpeaker}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
          >
            <Volume2 className="size-3.5" aria-hidden="true" />
            <span>{speakerFeedback ?? "Test speaker"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
