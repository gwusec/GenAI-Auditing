# Multi-stage build for self-hosting the TRAILS app + relay.
#
# Why multi-stage: Create-React-App bakes REACT_APP_* env vars at BUILD time, so
# the Supabase URL / anon key and the seam flags must be passed as build args
# (not runtime env). The run stage then serves the static build via server.js,
# which also acts as the LLM relay.
#
# Build context = repo root:  docker build -f self-host/Dockerfile ..

# ---------- build stage ----------
FROM node:22-alpine AS build
WORKDIR /app

# Supabase + feature flags baked into the static bundle
ARG REACT_APP_SUPABASE_URL
ARG REACT_APP_SUPABASE_ANON_KEY
ARG REACT_APP_AUTH=supabase
ARG REACT_APP_STUDIES=supabase
ARG REACT_APP_SESSIONS=supabase
ARG REACT_APP_PERSISTENCE=supabase
ARG REACT_APP_FEATURE0=on
# Self-host unlocks the commercial cloud connectors (public build = Ollama + WebLLM only).
ARG REACT_APP_COMMERCIAL_CONNECTORS=true
ENV REACT_APP_SUPABASE_URL=$REACT_APP_SUPABASE_URL \
    REACT_APP_SUPABASE_ANON_KEY=$REACT_APP_SUPABASE_ANON_KEY \
    REACT_APP_AUTH=$REACT_APP_AUTH \
    REACT_APP_STUDIES=$REACT_APP_STUDIES \
    REACT_APP_SESSIONS=$REACT_APP_SESSIONS \
    REACT_APP_PERSISTENCE=$REACT_APP_PERSISTENCE \
    REACT_APP_FEATURE0=$REACT_APP_FEATURE0 \
    REACT_APP_COMMERCIAL_CONNECTORS=$REACT_APP_COMMERCIAL_CONNECTORS \
    CI=false

COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---------- run stage ----------
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000
COPY --from=build /app/build ./build
COPY server/package.json server/package-lock.json ./
# All relay modules (server.js, app.js, config.js, providers.js, auth.js, ...).
COPY server/*.js ./
RUN npm ci --omit=dev
EXPOSE 3000
CMD ["node", "server.js"]
