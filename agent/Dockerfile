# syntax=docker/dockerfile:1

ARG PYTHON_VERSION=3.13
FROM ghcr.io/astral-sh/uv:python${PYTHON_VERSION}-bookworm-slim AS base

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# --- Build stage ---
FROM base AS build

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    g++ \
    python3-dev \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY src ./src
RUN uv sync --locked --no-dev

# --- Production stage ---
FROM base AS runner

ARG UID=10001
RUN adduser \
    --disabled-password \
    --gecos "" \
    --home "/app" \
    --shell "/sbin/nologin" \
    --uid "${UID}" \
    appuser

WORKDIR /app

COPY --from=build --chown=appuser:appuser /app /app

USER appuser

# Pre-download local Silero VAD & turn-detector-v1-mini ONNX weights into the image
# so Cloud Run cold starts never fetch model files at runtime.
RUN .venv/bin/prepaloud-agent download-files

ENV PORT=8080 \
    GOOGLE_GENAI_API_VERSION=v1beta \
    AGENT_NUM_IDLE_PROCESSES=1

EXPOSE 8080

CMD [".venv/bin/prepaloud-agent", "start"]
