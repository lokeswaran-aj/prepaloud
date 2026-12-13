# PrepAloud Voice AI Agent

LiveKit Agents worker powered by Google AI Studio's Gemini cascaded voice stack (single `GEMINI_API_KEY`):

- **STT**: `gemini-transcribe-live-1` (`en-IN`, `FlushingGeminiSTT` w/ VAD flush + `PREFLIGHT_TRANSCRIPT` overlap)
- **LLM**: `gemini-3.5-flash-lite` (`thinking_level="minimal"`)
- **TTS**: `gemini-3.8-flash-lite-tts` (`Zephyr`, wrapped in `StreamAdapter` with `use_tts_aligned_transcript=True`)
- **VAD & Turn Handling**: Silero VAD (`0.25s`), local `turn-detector-v1-mini`, `resume_false_interruption=True`, `preemptive_generation=True`, `preemptive_tts=True`

## Setup

```bash
cd agent
cp .env.example .env.local
# Set GEMINI_API_KEY in agent/.env.local (or it falls back to web/.env.local)
uv sync --dev
```

## Run Locally

### Console mode (Mac mic/speakers — no LiveKit server needed)

```bash
pnpm dev:agent:console
```

### LiveKit worker (`dev` mode with local Docker LiveKit)

```bash
docker compose up -d livekit
pnpm dev:agent
```

## Checks & Tests

```bash
pnpm --filter agent lint
pnpm --filter agent typecheck
pnpm --filter agent test
```
