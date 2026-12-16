"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  StartAudio,
  useConnectionState,
  useIsSpeaking,
  useLocalParticipant,
  useMediaDeviceSelect,
  useRoomContext,
  useTranscriptions,
  useVoiceAssistant,
} from "@livekit/components-react";
import { ConnectionState, DisconnectReason } from "livekit-client";
import {
  AlertCircle,
  ArrowLeft,
  Captions,
  Check,
  ChevronDown,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  SlidersHorizontal,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PrepAloudAvatar } from "@/components/logo";
import { cn } from "@/lib/cn";
import {
  consumeSessionHandoff,
  formatClock,
  formatInterviewMode,
} from "@/lib/session-handoff";
import type {
  SessionConnectionInfo,
  SessionDetailItem,
} from "@/lib/session-schema";
import { revalidateSessions } from "@/lib/use-dashboard-resources";

interface LiveInterviewRoomProps {
  session: SessionDetailItem;
}

type RoomLifecycleState =
  | { phase: "loading" }
  | {
      phase: "ready";
      connection: SessionConnectionInfo;
      initialMicId?: string;
      initialSpeakerId?: string;
    }
  | { phase: "saving"; reason: string }
  | { phase: "error"; message: string };

function formatAgentStatusLabel(
  connectionState: ConnectionState,
  agentState: string,
  hasAgent: boolean,
): string {
  if (connectionState === ConnectionState.Connecting) {
    return "Connecting to room…";
  }
  if (connectionState === ConnectionState.Reconnecting) {
    return "Reconnecting audio…";
  }
  if (!hasAgent || agentState === "disconnected" || agentState === "connecting") {
    return "Waiting for Alex to join…";
  }
  switch (agentState) {
    case "initializing":
      return "Getting ready…";
    case "speaking":
      return "Alex is speaking";
    case "thinking":
      return "Alex is thinking…";
    case "listening":
      return "Listening";
    default:
      return "Connected";
  }
}

function normalizeCaptionSpacing(text: string): string {
  return text
    .replace(
      /<(instructions?|system|thinking|thought|internal|note)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      "",
    )
    .replace(/<call:[a-zA-Z0-9_.:-]+(?:\{[^}]*\})?>?\s*/gi, "")
    .replace(/\[(?:TIME WARNING|PACE UPDATE|SYSTEM|INTERNAL)\]\s*/gi, "")
    .replace(/([.!?])([A-Z][a-z])/g, "$1 $2")
    .trim();
}

interface ActiveRoomStageProps {
  session: SessionDetailItem;
  initialMicId?: string;
  initialSpeakerId?: string;
  onFinishCall: (reason: string, agentWasPresent?: boolean) => void;
}

function ActiveRoomStage({
  session,
  initialMicId,
  initialSpeakerId,
  onFinishCall,
}: ActiveRoomStageProps) {
  const room = useRoomContext();
  const connectionState = useConnectionState();
  const { agent, state: agentState, agentAttributes } = useVoiceAssistant();
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const localSpeaking = useIsSpeaking(localParticipant);
  const transcriptions = useTranscriptions();

  const [captionsOpen, setCaptionsOpen] = useState(true);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [isTogglingMic, setIsTogglingMic] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [fallbackStartMs, setFallbackStartMs] = useState<number | null>(null);
  const appliedInitialDevicesRef = useRef(false);
  const sawAgentRef = useRef(false);
  const endingRef = useRef(false);
  const captionsScrollRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  const handleDeviceError = useCallback((err: Error) => {
    setDeviceError(err.message);
  }, []);

  const micSelect = useMediaDeviceSelect({
    kind: "audioinput",
    requestPermissions: false,
    onError: handleDeviceError,
  });
  const speakerSelect = useMediaDeviceSelect({
    kind: "audiooutput",
    requestPermissions: false,
    onError: handleDeviceError,
  });

  // Apply mic/speaker choices carried over from Step 3 once connected.
  useEffect(() => {
    if (
      connectionState !== ConnectionState.Connected ||
      appliedInitialDevicesRef.current
    ) {
      return;
    }
    appliedInitialDevicesRef.current = true;
    if (initialMicId) {
      void room.switchActiveDevice("audioinput", initialMicId).catch(() => {
        // Fall back silently to browser default if the device is gone.
      });
    }
    if (initialSpeakerId) {
      void room.switchActiveDevice("audiooutput", initialSpeakerId).catch(() => {
        // Some browsers (e.g. Safari) restrict setSinkId.
      });
    }
  }, [connectionState, initialMicId, initialSpeakerId, room]);

  // Track whether the agent joined so we detect clean agent-initiated wrap-ups.
  useEffect(() => {
    if (agent) {
      sawAgentRef.current = true;
    } else if (
      sawAgentRef.current &&
      !endingRef.current &&
      connectionState === ConnectionState.Connected
    ) {
      endingRef.current = true;
      void room.disconnect();
      onFinishCall("Interview complete", true);
    }
  }, [agent, connectionState, onFinishCall, room]);

  // Live 1-second timer tick (also anchors local fallback start timestamp once connected).
  useEffect(() => {
    const id = window.setInterval(() => {
      const tickNow = Date.now();
      setNowMs(tickNow);
      if (connectionState === ConnectionState.Connected) {
        setFallbackStartMs((prev) => prev ?? tickNow);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [connectionState]);

  const targetDurationSec = useMemo(() => {
    const attrVal = Number(agentAttributes?.["prepaloud.target_duration_sec"]);
    if (Number.isFinite(attrVal) && attrVal > 0) return attrVal;
    return session.targetDurationSec;
  }, [agentAttributes, session.targetDurationSec]);

  const startedAtMs = useMemo(() => {
    const attrVal = Number(agentAttributes?.["prepaloud.started_at_ms"]);
    if (Number.isFinite(attrVal) && attrVal > 0) return attrVal;
    if (session.startedAt) {
      const parsed = Date.parse(session.startedAt);
      if (!Number.isNaN(parsed)) return parsed;
    }
    return fallbackStartMs;
  }, [agentAttributes, fallbackStartMs, session.startedAt]);

  const elapsedSec =
    startedAtMs !== null ? Math.max(0, (nowMs - startedAtMs) / 1000) : 0;
  const remainingSec = Math.max(0, targetDurationSec - elapsedSec);
  const isFinalMinute = startedAtMs !== null && remainingSec <= 60;

  const activeTopicIndex = useMemo(() => {
    const raw = Number(agentAttributes?.["prepaloud.topic_index"]);
    if (Number.isInteger(raw) && raw >= 0 && raw < session.agenda.topics.length) {
      return raw;
    }
    const topicId = agentAttributes?.["prepaloud.topic_id"];
    if (topicId) {
      const idx = session.agenda.topics.findIndex((t) => t.id === topicId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [agentAttributes, session.agenda.topics]);

  const captionEntries = useMemo(() => {
    const localIdentity = localParticipant.identity;
    return transcriptions
      .map((item) => {
        const cleaned = normalizeCaptionSpacing(item.text);
        const isUser = item.participantInfo.identity === localIdentity;
        return {
          id: item.streamInfo.id,
          speaker: isUser ? "You" : "Alex",
          isUser,
          text: cleaned,
          timestamp: item.streamInfo.timestamp,
        };
      })
      .filter((entry) => entry.text.length > 0)
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [localParticipant.identity, transcriptions]);

  const lastCaptionText = captionEntries.at(-1)?.text ?? "";

  const handleCaptionsScroll = useCallback(() => {
    const el = captionsScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom <= 48;
  }, []);

  useEffect(() => {
    if (!captionsOpen) return;
    const el = captionsScrollRef.current;
    if (!el || !shouldAutoScrollRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [captionEntries.length, lastCaptionText, captionsOpen]);

  async function handleToggleMic() {
    if (isTogglingMic) return;
    setIsTogglingMic(true);
    setDeviceError(null);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch (err) {
      setDeviceError(
        err instanceof Error ? err.message : "Could not toggle microphone.",
      );
    } finally {
      setIsTogglingMic(false);
    }
  }

  async function handleEndInterview() {
    if (endingRef.current) return;
    endingRef.current = true;
    const hadAgent = Boolean(agent) || sawAgentRef.current;
    try {
      await room.disconnect();
    } catch {
      // Ignore disconnect errors when closing locally.
    }
    onFinishCall("Ending interview", hadAgent);
  }

  const aiSpeaking = agentState === "speaking";
  const isConnected = connectionState === ConnectionState.Connected;
  const statusLabel = formatAgentStatusLabel(
    connectionState,
    agentState,
    Boolean(agent),
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
      <RoomAudioRenderer />

      {/* Top slim bar matching dashboard chrome */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-rule bg-surface px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={cn(
              "size-2 shrink-0 rounded-full transition-colors",
              isConnected
                ? "bg-signal shadow-[0_0_0_3px_rgba(46,107,246,0.2)]"
                : "animate-pulse bg-ink-muted/40",
            )}
          />
          <span className="truncate text-sm font-semibold tracking-[-0.015em] text-ink">
            {session.jobTitle}
          </span>
          {session.jobCompany ? (
            <>
              <span aria-hidden="true" className="hidden text-rule sm:inline">
                /
              </span>
              <span className="hidden truncate text-xs text-ink-muted sm:inline">
                {session.jobCompany}
              </span>
            </>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden text-xs text-ink-muted md:inline">
            {formatInterviewMode(session.agenda.mode)}
          </span>
          <div
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors",
              isFinalMinute
                ? "border-signal/40 bg-signal/10 text-signal-ink dark:text-signal-bright"
                : "border-rule bg-surface-subtle text-ink",
            )}
            aria-label="Interview timer"
          >
            <span>{formatClock(elapsedSec)}</span>
            <span className="text-ink-muted/50">/</span>
            <span className="text-ink-muted">
              {formatClock(targetDurationSec)}
            </span>
          </div>
        </div>
      </header>

      {/* Autoplay safeguard banner (renders only if browser blocks audio playback) */}
      <StartAudio
        label="Enable audio"
        className="flex w-full cursor-pointer items-center justify-center gap-2 border-b border-signal/30 bg-signal/10 px-4 py-2 text-xs font-semibold text-signal-ink transition-colors hover:bg-signal/15 dark:text-signal-bright"
      />

      {/* Agenda progress strip matching Wizard step bar */}
      <div className="shrink-0 border-b border-rule bg-canvas px-4 py-3 sm:px-6">
        <ol
          aria-label="Interview agenda progress"
          className="mx-auto grid max-w-5xl gap-2"
          style={{
            gridTemplateColumns: `repeat(${session.agenda.topics.length}, minmax(0, 1fr))`,
          }}
        >
          {session.agenda.topics.map((topic, index) => {
            const isDone = index < activeTopicIndex;
            const isCurrent = index === activeTopicIndex;
            return (
              <li key={topic.id} className="min-w-0 space-y-1.5">
                <div
                  className={cn(
                    "h-1 rounded-full transition-colors duration-300",
                    isDone
                      ? "bg-ink"
                      : isCurrent
                        ? "bg-signal"
                        : "bg-rule",
                  )}
                />
                <div className="flex items-center gap-1.5">
                  {isDone ? (
                    <Check
                      className="size-3 shrink-0 text-ink-muted"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className={cn(
                      "truncate text-[11px] transition-colors",
                      isCurrent
                        ? "font-semibold text-ink"
                        : "text-ink-muted",
                    )}
                  >
                    {topic.title}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Main stage + optional live captions pane */}
      <main className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-4 overflow-hidden p-4 sm:p-6 lg:flex-row lg:items-stretch">
        {/* Voice centerpiece */}
        <section
          aria-label="Interviewer stage"
          className="relative flex min-h-0 flex-1 flex-col items-center justify-between overflow-hidden rounded-2xl border border-rule bg-surface px-6 py-5 sm:py-8"
        >
          <div className="relative z-10 flex w-full shrink-0 items-center justify-between text-xs">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-ink-muted">
              <Volume2
                className={cn(
                  "size-3.5 transition-colors",
                  aiSpeaking
                    ? "text-signal-ink dark:text-signal-bright"
                    : "text-ink-muted/60",
                )}
                aria-hidden="true"
              />
              <span>
                {session.jobCompany
                  ? `Alex, ${session.jobCompany}`
                  : "Alex, technical interviewer"}
              </span>
            </div>
          </div>

          <div className="relative z-10 my-auto flex flex-col items-center py-4 text-center">
            <PrepAloudAvatar
              speaking={aiSpeaking}
              tone="adaptive"
              className="size-28 sm:size-32"
            />

            <p
              aria-live="polite"
              className="mt-7 text-sm font-semibold tracking-[-0.01em] text-ink"
            >
              {statusLabel}
            </p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-ink-muted">
              {isFinalMinute
                ? "Less than a minute left. Wrapping up."
                : isMicrophoneEnabled
                  ? "Speak anytime. You can jump in while Alex is talking."
                  : "Microphone muted."}
            </p>
          </div>

          {/* Candidate self-status strip */}
          <div className="relative z-10 flex w-full shrink-0 items-center justify-between border-t border-rule pt-4 text-xs">
            <div className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-6 items-center justify-center rounded-full border transition-colors",
                  !isMicrophoneEnabled
                    ? "border-danger-ink/35 bg-danger-ink/10 text-danger-ink"
                    : localSpeaking
                      ? "border-signal/45 bg-signal/12 text-signal-ink dark:text-signal-bright"
                      : "border-rule bg-surface-subtle text-ink-muted",
                )}
              >
                {isMicrophoneEnabled ? (
                  <Mic className="size-3.5" />
                ) : (
                  <MicOff className="size-3.5" />
                )}
              </span>
              <span className="font-medium text-ink">You</span>
              <span className="text-ink-muted">
                {!isMicrophoneEnabled
                  ? "Muted"
                  : localSpeaking
                    ? "Speaking"
                    : "Mic live"}
              </span>
            </div>

            <span className="truncate text-ink-muted">
              {session.resumeFileName}
            </span>
          </div>
        </section>

        {/* Toggleable Live Captions panel */}
        {captionsOpen ? (
          <aside
            aria-label="Live captions"
            className="flex h-52 shrink-0 flex-col overflow-hidden rounded-2xl border border-rule bg-surface lg:h-auto lg:min-h-0 lg:w-[360px] lg:shrink-0"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-rule px-4 py-3">
              <span className="text-xs font-semibold text-ink">
                Live captions
              </span>
            </div>

            <div
              ref={captionsScrollRef}
              onScroll={handleCaptionsScroll}
              className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
            >
              {captionEntries.length === 0 ? (
                <p className="text-xs leading-relaxed text-ink-muted">
                  Captions appear here as you and Alex speak.
                </p>
              ) : (
                captionEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className={cn(
                      "space-y-1 border-l-2 pl-3",
                      entry.isUser ? "border-rule" : "border-signal",
                    )}
                  >
                    <span
                      className={cn(
                        "block text-[11px] font-semibold",
                        entry.isUser
                          ? "text-ink-muted"
                          : "text-signal-ink dark:text-signal-bright",
                      )}
                    >
                      {entry.speaker}
                    </span>
                    <p className="text-xs leading-relaxed text-ink/90">
                      {entry.text}
                    </p>
                  </div>
                ))
              )}
            </div>
          </aside>
        ) : null}
      </main>

      {/* Bottom control dock matching dashboard buttons */}
      <footer className="relative shrink-0 border-t border-rule bg-surface px-4 py-3.5 sm:px-6">
        {deviceError ? (
          <p
            role="alert"
            className="mx-auto mb-2.5 max-w-2xl text-center text-xs text-danger-ink"
          >
            {deviceError}
          </p>
        ) : null}

        {devicesOpen ? (
          <div className="mx-auto mb-3.5 grid max-w-xl gap-3 rounded-xl border border-rule bg-surface-subtle p-3.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs">
              <span className="font-semibold text-ink">Microphone</span>
              <div className="relative">
                <select
                  value={micSelect.activeDeviceId}
                  onChange={(e) => {
                    setDeviceError(null);
                    void micSelect.setActiveMediaDevice(e.target.value);
                  }}
                  className="h-9 w-full cursor-pointer appearance-none rounded-lg border border-rule bg-surface pr-9 pl-3 text-xs text-ink outline-none focus:border-ink"
                >
                  {micSelect.devices.length === 0 ? (
                    <option value="">System default</option>
                  ) : (
                    micSelect.devices.map((device, idx) => (
                      <option
                        key={device.deviceId || idx}
                        value={device.deviceId}
                      >
                        {device.label || `Microphone ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5 text-xs">
              <span className="font-semibold text-ink">Speaker output</span>
              <div className="relative">
                <select
                  value={speakerSelect.activeDeviceId}
                  onChange={(e) => {
                    setDeviceError(null);
                    void speakerSelect.setActiveMediaDevice(e.target.value);
                  }}
                  className="h-9 w-full cursor-pointer appearance-none rounded-lg border border-rule bg-surface pr-9 pl-3 text-xs text-ink outline-none focus:border-ink"
                >
                  {speakerSelect.devices.length === 0 ? (
                    <option value="">System default</option>
                  ) : (
                    speakerSelect.devices.map((device, idx) => (
                      <option
                        key={device.deviceId || idx}
                        value={device.deviceId}
                      >
                        {device.label || `Speaker ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
              </div>
            </label>
          </div>
        ) : null}

        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            disabled={isTogglingMic || !isConnected}
            onClick={() => void handleToggleMic()}
            className={cn(
              "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-4 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              isMicrophoneEnabled
                ? "border-rule bg-surface text-ink hover:border-ink-muted"
                : "border-danger-ink/40 bg-danger-ink/10 font-semibold text-danger-ink hover:bg-danger-ink/15",
            )}
          >
            {isMicrophoneEnabled ? (
              <>
                <Mic className="size-3.5" aria-hidden="true" />
                <span>Mute</span>
              </>
            ) : (
              <>
                <MicOff className="size-3.5" aria-hidden="true" />
                <span>Unmute</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDevicesOpen((prev) => !prev)}
            aria-expanded={devicesOpen}
            className={cn(
              "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-4 text-xs font-medium transition-colors",
              devicesOpen
                ? "border-ink bg-ink text-canvas"
                : "border-rule bg-surface text-ink hover:border-ink-muted",
            )}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>Audio</span>
          </button>

          <button
            type="button"
            onClick={() => setCaptionsOpen((prev) => !prev)}
            aria-pressed={captionsOpen}
            className={cn(
              "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-4 text-xs font-medium transition-colors",
              captionsOpen
                ? "border-ink bg-ink text-canvas"
                : "border-rule bg-surface text-ink hover:border-ink-muted",
            )}
          >
            <Captions className="size-3.5" aria-hidden="true" />
            <span>Captions</span>
          </button>

          <button
            type="button"
            onClick={() => void handleEndInterview()}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[var(--danger)] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90"
          >
            <PhoneOff className="size-3.5" aria-hidden="true" />
            <span>End interview</span>
          </button>
        </div>
      </footer>
    </div>
  );
}

export function LiveInterviewRoom({ session }: LiveInterviewRoomProps) {
  const router = useRouter();
  const [state, setState] = useState<RoomLifecycleState>({ phase: "loading" });
  const savingStartedRef = useRef(false);

  // Hydrate LiveKit credentials from Wizard handoff or mint a fresh reconnect token.
  useEffect(() => {
    let cancelled = false;

    async function initConnection() {
      const handoff = consumeSessionHandoff(session.id);
      if (handoff) {
        if (!cancelled) {
          setState({
            phase: "ready",
            connection: handoff.connection,
            initialMicId: handoff.micDeviceId,
            initialSpeakerId: handoff.speakerDeviceId,
          });
        }
        return;
      }

      try {
        const response = await fetch(`/api/sessions/${session.id}/token`, {
          method: "POST",
          cache: "no-store",
        });
        if (cancelled) return;

        if (response.status === 409) {
          void revalidateSessions();
          router.replace(`/app/sessions/${session.id}`);
          return;
        }

        const payload = (await response.json().catch(() => ({}))) as {
          connection?: SessionConnectionInfo;
          error?: string;
        };

        if (!response.ok || !payload.connection) {
          setState({
            phase: "error",
            message:
              payload.error ?? "Could not obtain a room connection token.",
          });
          return;
        }

        setState({
          phase: "ready",
          connection: payload.connection,
        });
      } catch {
        if (!cancelled) {
          setState({
            phase: "error",
            message:
              "Network error while connecting to the screening room. Refresh to retry.",
          });
        }
      }
    }

    void initConnection();
    return () => {
      cancelled = true;
    };
  }, [router, session.id]);

  const finishAndPersist = useCallback(
    (reason: string, agentWasPresent = true) => {
      if (savingStartedRef.current) return;
      savingStartedRef.current = true;
      setState({ phase: "saving", reason });

      void (async () => {
        // Give the agent's shutdown callback up to ~15s to finalize audio, upload & persist
        // transcript. If no agent was in the room (orphaned rejoin), fail over quickly.
        const maxAttempts = agentWasPresent ? 15 : 3;
        let finalized = false;

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          try {
            const res = await fetch(`/api/sessions/${session.id}`, {
              cache: "no-store",
            });
            if (res.ok) {
              const payload = (await res.json()) as {
                session?: SessionDetailItem;
              };
              if (
                payload.session &&
                (payload.session.status === "completed" ||
                  payload.session.status === "failed")
              ) {
                finalized = true;
                break;
              }
            }
          } catch {
            // Keep polling briefly on transient hiccups.
          }
          await new Promise((resolve) => window.setTimeout(resolve, 1000));
        }

        if (!finalized) {
          try {
            await fetch(`/api/sessions/${session.id}/end`, {
              method: "POST",
              cache: "no-store",
            });
          } catch {
            // Best-effort fallback; stale-session reconciliation will also clean up.
          }
        }

        void revalidateSessions();
        router.refresh();
        router.replace(`/app/sessions/${session.id}`);
      })();
    },
    [router, session.id],
  );

  const initialMicId =
    state.phase === "ready" ? state.initialMicId : undefined;
  const audioProp = useMemo(
    () => (initialMicId ? { deviceId: initialMicId } : true),
    [initialMicId],
  );

  if (state.phase === "loading") {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center bg-canvas px-6 text-center text-ink">
        <Loader2
          className="size-6 animate-spin text-signal-ink dark:text-signal-bright"
          aria-hidden="true"
        />
        <p className="mt-4 text-sm font-medium">Opening screening room…</p>
        <p className="mt-1 text-xs text-ink-muted">
          {session.jobCompany
            ? `${session.jobTitle} at ${session.jobCompany}`
            : session.jobTitle}
        </p>
      </div>
    );
  }

  if (state.phase === "saving") {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center bg-canvas px-6 text-center text-ink">
        <Loader2
          className="size-6 animate-spin text-signal-ink dark:text-signal-bright"
          aria-hidden="true"
        />
        <p className="mt-4 text-sm font-semibold">{state.reason}</p>
        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-ink-muted">
          Saving your recording and conversation transcript…
        </p>
        <Link
          href={`/app/sessions/${session.id}`}
          className="mt-6 inline-flex h-9 items-center rounded-lg border border-rule bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
        >
          Open session summary
        </Link>
      </div>
    );
  }

  if (state.phase === "error") {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center bg-canvas px-6 text-center text-ink">
        <AlertCircle
          className="size-7 text-danger-ink"
          aria-hidden="true"
        />
        <h1 className="mt-4 text-base font-semibold">
          Could not join screening room
        </h1>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
          {state.message}
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link
            href="/app/sessions"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rule bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-ink-muted"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Back to sessions</span>
          </Link>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="button--brand inline-flex h-9 cursor-pointer items-center rounded-lg px-4 text-xs font-semibold"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <LiveKitRoom
      serverUrl={state.connection.livekitUrl}
      token={state.connection.token}
      connect={true}
      audio={audioProp}
      video={false}
      onDisconnected={(reason) => {
        if (
          reason === DisconnectReason.CLIENT_INITIATED ||
          reason === DisconnectReason.ROOM_DELETED ||
          reason === DisconnectReason.PARTICIPANT_REMOVED
        ) {
          finishAndPersist("Interview ended");
        } else {
          finishAndPersist("Disconnected from room");
        }
      }}
      onError={(err) => {
        setState({
          phase: "error",
          message: err.message || "Lost connection to the voice server.",
        });
      }}
    >
      <ActiveRoomStage
        session={session}
        initialMicId={state.initialMicId}
        initialSpeakerId={state.initialSpeakerId}
        onFinishCall={finishAndPersist}
      />
    </LiveKitRoom>
  );
}
