# Runs the UI (`node server/index.js`) and the sync (`node bin/bdui.js sync --loop`).
FROM node:24-slim AS tools
# `bd` has to be the version that the other computer uses.
ARG BD_VERSION=1.1.2
ARG BD_SHA256=a72d71ed374955dc9f83a0f90b54bd7b6a0016709dd1676ae2e368651ed401c2
ARG DOLT_VERSION=2.2.3
ARG DOLT_SHA256=ffafa7cc172cada5f77ca3fb96306545ddac44a111625f75f870306c7f197301
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl
WORKDIR /download
RUN curl -fsSLo bd.tar.gz "https://github.com/steveyegge/beads/releases/download/v${BD_VERSION}/beads_${BD_VERSION}_linux_amd64.tar.gz" \
  && curl -fsSLo dolt.tar.gz "https://github.com/dolthub/dolt/releases/download/v${DOLT_VERSION}/dolt-linux-amd64.tar.gz" \
  && echo "${BD_SHA256}  bd.tar.gz" | sha256sum -c - \
  && echo "${DOLT_SHA256}  dolt.tar.gz" | sha256sum -c - \
  && tar -xzf bd.tar.gz bd \
  && tar -xzf dolt.tar.gz --strip-components=2 dolt-linux-amd64/bin/dolt

FROM node:24-slim AS app
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends git rsync \
  && rm -rf /var/lib/apt/lists/*
COPY --from=tools /download/bd /download/dolt /usr/local/bin/
COPY --from=app /app /app
USER node
# Both tools send usage statistics by default.
RUN bd metrics off \
  && dolt config --global --add metrics.disabled true \
  && dolt config --global --add versioncheck.disabled true \
  && git config --global beads.role maintainer
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["node", "/app/server/index.js"]
