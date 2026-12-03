# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim AS agent
WORKDIR /src/agent
COPY agent/package.json agent/package-lock.json ./
RUN npm ci
COPY agent/ ./
RUN npm run build

FROM python:3.12-slim-bookworm AS runtime
LABEL org.opencontainers.image.source="https://github.com/gridhaven/gridhaven" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.title="gridhaven"

RUN apt-get update \
    && apt-get install -y --no-install-recommends iputils-ping nmap \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY backend/pyproject.toml ./backend/pyproject.toml
COPY backend/gridhaven ./backend/gridhaven
RUN pip install --no-cache-dir ./backend && rm -rf /build

COPY --from=frontend /src/frontend/dist /app/static
COPY --from=agent /src/agent/dist /app/agent

RUN groupadd --gid 10001 gridhaven \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin gridhaven \
    && mkdir -p /data \
    && chown gridhaven:gridhaven /data

ENV GRIDHAVEN_DATA_DIR=/data \
    GRIDHAVEN_STATIC_DIR=/app/static \
    GRIDHAVEN_AGENT_DIST_DIR=/app/agent \
    GRIDHAVEN_PORT=8080 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

USER gridhaven
WORKDIR /app
VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"GRIDHAVEN_PORT\",\"8080\")}/api/health',timeout=4)"

CMD ["sh", "-c", "exec uvicorn gridhaven.main:create_app --factory --host 0.0.0.0 --port \"${GRIDHAVEN_PORT:-8080}\" --proxy-headers --forwarded-allow-ips=\"*\""]
