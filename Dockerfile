# LayAudit: one image for every deployment.
#
# The browser app is built once, with no deployment settings in it. The relay
# (server/) serves it and, when a browser opens it, says which backend to use
# (GET /trails-config.json). So the image is configured when the container
# starts, with environment variables: TRAILS_BACKEND=local|supabase,
# SUPABASE_URL, SUPABASE_ANON_KEY, model servers and provider keys. See
# .env.example, docker-compose.yml and docs/deploy-*.md.

# --- Build the browser app ------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# .env files are not copied (.dockerignore), so no REACT_APP_* value is baked in.
RUN npm run build

# --- Run the relay, which also serves the app ----------------------------------------
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/*.js server/practiceAgent.json ./
COPY --from=build /app/build ./build
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.js"]
