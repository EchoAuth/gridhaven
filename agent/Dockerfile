# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY packaging ./packaging
RUN npm run build

FROM node:22-bookworm-slim
ARG VERSION=dev
LABEL org.opencontainers.image.title="gridhaven-agent" \
      org.opencontainers.image.description="Gridhaven node agent: reports host metrics to a Gridhaven main station" \
      org.opencontainers.image.source="https://github.com/EchoAuth/gridhaven" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}"

RUN groupadd --system --gid 10002 gridhaven \
 && useradd --system --uid 10002 --gid 10002 --no-create-home --shell /usr/sbin/nologin gridhaven \
 && mkdir -p /var/lib/gridhaven-agent \
 && chown 10002:10002 /var/lib/gridhaven-agent

ENV GRIDHAVEN_STATE_DIR=/var/lib/gridhaven-agent \
    GRIDHAVEN_HOST_ROOT=/host \
    GRIDHAVEN_IN_DOCKER=1
COPY --from=build /src/dist/gridhaven-agent.mjs /app/gridhaven-agent.mjs

VOLUME /var/lib/gridhaven-agent
USER 10002:10002
# No HEALTHCHECK: the agent is a client; the main station shows when it stops reporting.
ENTRYPOINT ["node","/app/gridhaven-agent.mjs"]
