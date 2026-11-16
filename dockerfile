# Turnkey image: builds the Vite app, then serves it through the relay (server.js).
# `docker compose up --build` does everything — no host-side `npm run build` needed.

# --- Build stage: compile the Vite frontend ---
FROM node:22-alpine AS build
WORKDIR /app

# Optional Supabase backend. Vite inlines REACT_APP_* at build time, and .env is
# not copied into the image (.dockerignore), so these come in as build args (wired
# from docker-compose.yml -> the .env next to it). Leave blank to keep the local
# backend; set REACT_APP_BACKEND=supabase plus the URL/key to use Supabase.
ARG REACT_APP_SUPABASE_URL=
ARG REACT_APP_SUPABASE_ANON_KEY=
ARG REACT_APP_BACKEND=
ENV REACT_APP_SUPABASE_URL=$REACT_APP_SUPABASE_URL \
    REACT_APP_SUPABASE_ANON_KEY=$REACT_APP_SUPABASE_ANON_KEY \
    REACT_APP_BACKEND=$REACT_APP_BACKEND

COPY package.json package-lock.json* ./
RUN npm ci
COPY . .
RUN npm run build

# --- Production stage: the relay holds API keys + serves the built app ---
FROM node:22-alpine AS production
WORKDIR /app

COPY --from=build /app/build ./build
COPY server/package.json server/package-lock.json ./
# All relay modules (server.js, app.js, config.js, providers.js, auth.js, ...).
COPY server/*.js ./
RUN npm ci --omit=dev

EXPOSE 3000
ENV NODE_ENV=production
CMD ["node", "server.js"]
