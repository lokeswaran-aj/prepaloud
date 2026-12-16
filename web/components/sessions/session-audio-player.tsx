"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/session-handoff";
import type { TranscriptTurn } from "@/lib/session-schema";

const PLAYBACK_RATES = [1, 1.25, 1.5, 2] as const;

export interface AudioSeekRequest {
  seconds: number;
  autoPlay: boolean;
  nonce: number;
}

interface SessionAudioPlayerProps {
  sessionId: string;
  fallbackDurationSec: number | null;
  turns: TranscriptTurn[];
  topicTitleMap?: Map<string, string>;
  coachingTimestamps?: number[];
  seekRequest: AudioSeekRequest | null;
  onPlaybackChange?: (currentTimeSec: number, isPlaying: boolean) => void;
}

export function SessionAudioPlayer({
  sessionId,
  fallbackDurationSec,
  turns,
  topicTitleMap,
  coachingTimestamps = [],
  seekRequest,
  onPlaybackChange,
}: SessionAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const loadPromiseRef = useRef<Promise<string | null> | null>(null);
  const activeRef = useRef(true);
  const pendingSeekRef = useRef<{ seconds: number; autoPlay: boolean } | null>(
    null,
  );
  const lastHandledNonceRef = useRef<number>(-1);
  const onPlaybackChangeRef = useRef(onPlaybackChange);
  const playbackRateRef = useRef<number>(PLAYBACK_RATES[0]);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [autoplayNotice, setAutoplayNotice] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(fallbackDurationSec ?? 0);
  const [rateIndex, setRateIndex] = useState(0);

  useEffect(() => {
    onPlaybackChangeRef.current = onPlaybackChange;
  }, [onPlaybackChange]);

  useEffect(() => {
    playbackRateRef.current = PLAYBACK_RATES[rateIndex];
  }, [rateIndex]);

  const applyPendingSeek = useCallback(async (el: HTMLAudioElement) => {
    const pending = pendingSeekRef.current;
    if (!pending || !activeRef.current) return;
    pendingSeekRef.current = null;

    const maxDuration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    const clamped = Math.max(
      0,
      maxDuration > 0 ? Math.min(pending.seconds, maxDuration) : pending.seconds,
    );
    el.currentTime = clamped;
    setCurrentTime(clamped);

    if (pending.autoPlay) {
      try {
        await el.play();
        if (activeRef.current) {
          setAutoplayNotice(false);
        }
      } catch {
        if (activeRef.current) {
          setAutoplayNotice(true);
          onPlaybackChangeRef.current?.(clamped, false);
        }
      }
    } else {
      onPlaybackChangeRef.current?.(clamped, !el.paused);
    }
  }, []);

  const ensureAudioLoaded = useCallback(async (): Promise<string | null> => {
    if (!activeRef.current) return null;
    if (blobUrlRef.current) {
      return blobUrlRef.current;
    }
    if (loadPromiseRef.current) {
      return loadPromiseRef.current;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const promise = (async () => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const response = await fetch(`/api/sessions/${sessionId}/recording`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted || !activeRef.current) {
          return null;
        }
        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok || !contentType.toLowerCase().startsWith("audio/")) {
          const payload = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          if (!controller.signal.aborted && activeRef.current) {
            setErrorMessage(
              payload.error ?? "Recording could not be loaded for this session.",
            );
          }
          return null;
        }
        const blob = await response.blob();
        if (controller.signal.aborted || !activeRef.current) {
          return null;
        }
        const objectUrl = URL.createObjectURL(blob);
        blobUrlRef.current = objectUrl;
        setAudioUrl(objectUrl);

        const el = audioRef.current;
        if (el && el.src !== objectUrl) {
          el.src = objectUrl;
          el.playbackRate = playbackRateRef.current;
          el.load();
        }
        return objectUrl;
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === "AbortError") ||
          controller.signal.aborted ||
          !activeRef.current
        ) {
          return null;
        }
        setErrorMessage("Network error while loading the audio recording.");
        return null;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          loadPromiseRef.current = null;
        }
        if (activeRef.current) {
          setIsLoading(false);
        }
      }
    })();

    loadPromiseRef.current = promise;
    return promise;
  }, [sessionId]);

  // Manage `<Activity>` visibility & unmount lifecycle: preload when shown, abort/pause/revoke when hidden.
  useLayoutEffect(() => {
    activeRef.current = true;
    const el = audioRef.current;
    void ensureAudioLoaded();

    return () => {
      activeRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      loadPromiseRef.current = null;
      pendingSeekRef.current = null;

      if (el) {
        if (!el.paused) {
          el.pause();
        }
        el.removeAttribute("src");
        el.load();
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }

      setAudioUrl(null);
      setIsLoading(false);
      setIsPlaying(false);
      setCurrentTime(0);
      setErrorMessage(null);
      setAutoplayNotice(false);
      onPlaybackChangeRef.current?.(0, false);
    };
  }, [ensureAudioLoaded]);

  const seekAndPlay = useCallback(
    async (targetSec: number, autoPlay: boolean) => {
      pendingSeekRef.current = { seconds: targetSec, autoPlay };
      const url = await ensureAudioLoaded();
      if (!url || !activeRef.current) return;

      const el = audioRef.current;
      if (!el) return;

      if (el.src !== url) {
        el.src = url;
        el.playbackRate = playbackRateRef.current;
        el.load();
      }

      if (el.readyState >= 1) {
        await applyPendingSeek(el);
      }
      // Otherwise `onLoadedMetadata` will consume `pendingSeekRef.current` once ready.
    },
    [applyPendingSeek, ensureAudioLoaded],
  );

  useEffect(() => {
    if (!seekRequest || seekRequest.nonce === lastHandledNonceRef.current) {
      return;
    }
    lastHandledNonceRef.current = seekRequest.nonce;
    void seekAndPlay(seekRequest.seconds, seekRequest.autoPlay);
  }, [seekAndPlay, seekRequest]);

  async function handleTogglePlay() {
    const el = audioRef.current;
    if (!el || !activeRef.current) return;

    if (!el.paused) {
      el.pause();
      return;
    }

    const url = await ensureAudioLoaded();
    if (!url || !activeRef.current) return;

    if (el.src !== url) {
      el.src = url;
      el.playbackRate = playbackRateRef.current;
      el.load();
    }

    try {
      await el.play();
      if (activeRef.current) {
        setAutoplayNotice(false);
        setErrorMessage(null);
      }
    } catch {
      if (activeRef.current) {
        setErrorMessage("Could not start playback. Check your audio output and try again.");
      }
    }
  }

  function handleSkip(deltaSec: number) {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    const total =
      Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const next = Math.max(
      0,
      total > 0 ? Math.min(total, el.currentTime + deltaSec) : 0,
    );
    el.currentTime = next;
    setCurrentTime(next);
    onPlaybackChangeRef.current?.(next, !el.paused);
  }

  const effectiveDuration = useMemo(() => {
    if (duration > 0) return duration;
    if (fallbackDurationSec && fallbackDurationSec > 0) {
      return fallbackDurationSec;
    }
    const lastTurnEnd = turns.reduce(
      (max, t) => Math.max(max, t.endOffsetSec),
      0,
    );
    return lastTurnEnd > 0 ? lastTurnEnd : 0;
  }, [duration, fallbackDurationSec, turns]);

  function handleScrub(nextSec: number) {
    if (!audioUrl || effectiveDuration <= 0) return;
    setCurrentTime(nextSec);
    const el = audioRef.current;
    if (el && el.readyState >= 1) {
      el.currentTime = nextSec;
      onPlaybackChangeRef.current?.(nextSec, !el.paused);
    } else {
      void seekAndPlay(nextSec, false);
    }
  }

  function handleCycleRate() {
    const nextIndex = (rateIndex + 1) % PLAYBACK_RATES.length;
    setRateIndex(nextIndex);
    playbackRateRef.current = PLAYBACK_RATES[nextIndex];
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIndex];
    }
  }

  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;
  const playbackRate = PLAYBACK_RATES[rateIndex];
  const canScrub = Boolean(audioUrl) && effectiveDuration > 0 && !errorMessage;

  const activeTopicTitle = useMemo(() => {
    if (!topicTitleMap || turns.length === 0) return null;
    const active = turns.find(
      (turn) =>
        currentTime >= Math.max(0, turn.startOffsetSec - 0.3) &&
        currentTime <= turn.endOffsetSec + 0.6,
    );
    if (active?.topicId) {
      return topicTitleMap.get(active.topicId) ?? null;
    }
    return null;
  }, [currentTime, topicTitleMap, turns]);

  const speakerSegments = useMemo(() => {
    if (effectiveDuration <= 0) return { assistant: [], user: [] };
    const assistant: Array<{
      id: string;
      leftPct: number;
      widthPct: number;
      endSec: number;
    }> = [];
    const user: Array<{
      id: string;
      leftPct: number;
      widthPct: number;
      endSec: number;
    }> = [];

    for (const turn of turns) {
      const start = Math.max(0, turn.startOffsetSec);
      const end = Math.max(start + 0.25, turn.endOffsetSec);
      const leftPct = Math.min(99.2, (start / effectiveDuration) * 100);
      const widthPct = Math.min(
        100 - leftPct,
        Math.max(0.8, ((end - start) / effectiveDuration) * 100),
      );
      const seg = { id: turn.id, leftPct, widthPct, endSec: end };
      if (turn.role === "user") {
        user.push(seg);
      } else {
        assistant.push(seg);
      }
    }
    return { assistant, user };
  }, [effectiveDuration, turns]);

  return (
    <section
      aria-label="Interview recording"
      className="space-y-3 border-b border-rule pb-6"
    >
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
          el.playbackRate = playbackRateRef.current;
          void applyPendingSeek(el);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          onPlaybackChangeRef.current?.(t, !e.currentTarget.paused);
        }}
        onPlay={(e) => {
          setErrorMessage(null);
          setAutoplayNotice(false);
          setIsPlaying(true);
          onPlaybackChangeRef.current?.(e.currentTarget.currentTime, true);
        }}
        onPause={(e) => {
          setIsPlaying(false);
          onPlaybackChangeRef.current?.(e.currentTarget.currentTime, false);
        }}
        onEnded={() => {
          setIsPlaying(false);
          onPlaybackChangeRef.current?.(0, false);
        }}
        onError={() => {
          if (!activeRef.current || !blobUrlRef.current) return;
          setIsPlaying(false);
          setErrorMessage("Audio playback failed for this recording.");
        }}
      />

      {/* Transport header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleTogglePlay()}
            aria-label={isPlaying ? "Pause recording" : "Play recording"}
            className={cn(
              "inline-flex size-9 cursor-pointer items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60",
              isPlaying
                ? "bg-signal text-white hover:opacity-90"
                : "bg-ink text-canvas hover:opacity-90",
            )}
          >
            {isLoading ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : isPlaying ? (
              <Pause className="size-4 fill-current" aria-hidden="true" />
            ) : (
              <Play
                className="size-4 translate-x-[1px] fill-current"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            disabled={!canScrub || isLoading}
            onClick={() => handleSkip(-10)}
            aria-label="Rewind 10 seconds"
            title="Back 10s"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={!canScrub || isLoading}
            onClick={() => handleSkip(10)}
            aria-label="Forward 10 seconds"
            title="Forward 10s"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCw className="size-3.5" aria-hidden="true" />
          </button>

          <div className="ml-1 flex items-baseline gap-2">
            <span className="text-xs font-semibold tabular-nums text-ink">
              {formatClock(currentTime)}
              <span className="font-normal text-ink-muted">
                {" "}
                /{" "}
                {effectiveDuration > 0 ? formatClock(effectiveDuration) : "—"}
              </span>
            </span>
            {activeTopicTitle ? (
              <span className="hidden truncate text-xs text-ink-muted sm:inline">
                {activeTopicTitle}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-4">
          {turns.length > 0 ? (
            <div
              aria-hidden="true"
              className="hidden items-center gap-3 text-[11px] text-ink-muted sm:flex"
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-3 rounded-full bg-ink-muted/35" />
                Alex
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-3 rounded-full bg-signal" />
                You
              </span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleCycleRate}
            aria-label={`Playback speed ${playbackRate}x`}
            className="inline-flex h-7 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-rule bg-surface text-xs font-semibold tabular-nums text-ink transition-colors hover:border-ink-muted"
          >
            {playbackRate}×
          </button>
        </div>
      </div>

      {/* Dual-lane voice conversation timeline */}
      <div
        className={cn(
          "relative select-none rounded-lg border border-rule bg-surface px-3 py-2.5 transition-shadow focus-within:ring-2 focus-within:ring-signal/60",
          !canScrub ? "opacity-60" : "",
        )}
      >
        <div className="relative space-y-2 py-0.5">
          {/* Top lane: Alex */}
          <div className="relative h-2 w-full overflow-hidden rounded-full bg-canvas">
            {speakerSegments.assistant.map((seg) => {
              const played = currentTime >= seg.endSec;
              return (
                <span
                  key={seg.id}
                  aria-hidden="true"
                  className={cn(
                    "absolute top-0 bottom-0 rounded-full transition-colors",
                    played ? "bg-ink-muted/60" : "bg-ink-muted/25",
                  )}
                  style={{ left: `${seg.leftPct}%`, width: `${seg.widthPct}%` }}
                />
              );
            })}
          </div>

          {/* Bottom lane: Candidate (You) */}
          <div className="relative h-2 w-full overflow-hidden rounded-full bg-canvas">
            {speakerSegments.user.map((seg) => {
              const played = currentTime >= seg.endSec;
              return (
                <span
                  key={seg.id}
                  aria-hidden="true"
                  className={cn(
                    "absolute top-0 bottom-0 rounded-full transition-colors",
                    played ? "bg-signal" : "bg-signal/40",
                  )}
                  style={{ left: `${seg.leftPct}%`, width: `${seg.widthPct}%` }}
                />
              );
            })}
          </div>

          {/* Coaching moment markers on the timeline */}
          {effectiveDuration > 0
            ? coachingTimestamps.map((ts, idx) => {
                const leftPct = Math.min(
                  99,
                  Math.max(1, (ts / effectiveDuration) * 100),
                );
                return (
                  <span
                    key={`${ts}-${idx}`}
                    aria-hidden="true"
                    title={`Coaching moment at ${formatClock(ts)}`}
                    className="pointer-events-none absolute -top-0.5 size-1.5 -translate-x-1/2 rounded-full bg-amber-500 dark:bg-amber-400"
                    style={{ left: `${leftPct}%` }}
                  />
                );
              })
            : null}

          {/* Continuous playhead needle */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1 -bottom-1 w-[2px] -translate-x-1/2 rounded-full bg-ink transition-[left] duration-75"
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Native accessible scrub input layered cleanly over the timeline */}
        <input
          type="range"
          aria-label="Seek interview recording"
          aria-valuetext={`${formatClock(currentTime)} of ${formatClock(effectiveDuration)}`}
          disabled={!canScrub}
          min={0}
          max={effectiveDuration}
          step={0.25}
          value={Math.min(currentTime, effectiveDuration)}
          onChange={(e) => handleScrub(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
      </div>

      {autoplayNotice && !errorMessage ? (
        <p className="text-xs text-ink-muted">
          Seeked to {formatClock(currentTime)} — press Play to listen.
        </p>
      ) : null}

      {errorMessage ? (
        <p
          role="alert"
          className="flex items-center gap-1.5 text-xs text-danger-ink"
        >
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </p>
      ) : null}
    </section>
  );
}
