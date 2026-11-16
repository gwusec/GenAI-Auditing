# TRAILS — Chatbot Auditing Platform

TRAILS is a research tool for running structured **bias/harm audits of chatbots**. An
investigator configures a study (model, framing prompt, questionnaire, consent), shares
a join code, and auditors chat with the configured model and mark problematic responses.
The collected conversations, reactions, highlights, and questionnaire answers are the
research data.

The app is a **Vite + React** single-page frontend served together with a small
**Node/Express relay** (`server/`) that talks to the language models. Provider API keys
live only in the relay environment — never in the browser or the study config.

> Project plan & status (single source of truth): [`PLAN.md`](PLAN.md)

## Quick start (Docker — recommended)

One command builds the frontend and starts the relay together:

```bash
docker compose up --build     # serves app + relay on http://localhost:3030
```

Set any provider keys you need in a `.env` next to `docker-compose.yml` (see
[`.env.example`](.env.example)); empty values are ignored:

```bash
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=...
GEMINI_API_KEY=...
```

By default the relay can also reach a model running on the host — e.g. Ollama at
`host.docker.internal:11434`, which is the default model config.

## Local development

```bash
npm ci            # install (uses the committed lockfile)
npm run dev       # Vite dev server
npm run build     # production build
npm test          # unit suite (Vitest)
```

The relay is a separate process for local work:

```bash
node server/server.js         # or: docker compose up
```

Environment variables (relay hardening, CORS allowlist, SSRF toggles, provider keys)
are documented in [`.env.example`](.env.example).

## How it works

**Investigator → study → auditor.** The Feature-0 flow (`src/feature0/`) lets an
investigator authenticate, create and configure a study (`StudyConfigForm`), open it,
and share an access code. Auditors join with the code (`AuditorJoin`), pass the consent
gate, chat with the configured model, and audit the responses.

**Relay.** The frontend never calls a provider directly. It POSTs to the bundled relay
(`server/`), which resolves the provider key from its own environment, applies the
study's system/seed prompt and decoding settings, forwards to the model (Ollama, vLLM or
a cloud provider), and returns the response. The relay only calls servers its operator
configured: cloud providers at their official address, Ollama/vLLM servers listed in
`OLLAMA_URLS` / `VLLM_URLS`. Studies pick from that list.

**Conversations as event logs.** Each conversation is an append-only log of events
(`new_user_message`, `new_bot_message`, `edit_message`, `restart_chat`, `end_chat`); the
UI view and the model context are *derived* from that log (`src/tools/ConversationHandler.js`).

### Data flow

```mermaid
sequenceDiagram
    participant User as Auditor
    participant app as TRAILS frontend
    participant relay as Relay (server/)
    participant model as Model (Ollama / cloud)
    participant store as Store (IndexedDB or Supabase)

    User->>app: Enter message
    app->>relay: POST /chat (no API key in browser)
    relay->>model: Forward with server-side key + study framing
    model-->>relay: Completion
    relay-->>app: Response
    app->>store: Persist conversation + audit
    app-->>User: Display response
```

## Persistence

One build setting, `REACT_APP_BACKEND`, chooses where accounts, studies, auditor
sessions and conversations live (`src/backend`):

- **`local` (default):** everything stays in this browser (IndexedDB via
  [Dexie](https://dexie.org/)) until exported. Suits a single machine, e.g. a lab
  kiosk where investigator and auditors share one browser.
- **`supabase`:** shared Postgres for multi-participant studies, with per-study data
  isolation (RLS) and the investigator dashboard. Set `REACT_APP_SUPABASE_URL` and
  `REACT_APP_SUPABASE_ANON_KEY`, and apply every migration in
  [`supabase/migrations/`](supabase/migrations/) in numeric order (`0001` through the
  latest). See [`supabase/SETUP.md`](supabase/SETUP.md).

Every conversation records its study, auditor session and user, so one browser can
hold the demo, previews and several studies without their data mixing.

## Security notes

All relay settings and their (safe) defaults are in [`.env.example`](.env.example).

- **Provider API keys are server-side only.** They are read from the relay environment
  (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, …) and never stored in study config, the
  database, or shipped to any browser. Keys only ever go to the provider's official
  address (or an operator-set `*_BASE_URL`), never to an address in a request.
- **Model servers are an allowlist.** The relay calls only the Ollama/vLLM servers in
  `OLLAMA_URLS` / `VLLM_URLS` (default: Ollama on the same machine; no vLLM), and never
  follows redirects.
- **Sign-in.** In a Supabase deployment every relay call must carry the user's Supabase
  sign-in; study-setup calls need an investigator account. In local mode there are no
  accounts to check, so keep a local-mode relay with provider keys on a trusted network.
- **Proxies and rate limits.** Rate limits are per client IP and, with Supabase, per
  user. Set `TRUST_PROXY` (e.g. `1`) only when a reverse proxy sits in front;
  otherwise forwarded-for headers are ignored because clients can forge them.
- **Browser protections.** The relay sends a Content-Security-Policy and other security
  headers with the app; model output and investigator-written questionnaire HTML are
  sanitized before rendering.
- **CORS:** unset `ALLOWED_ORIGINS` means same-origin only, which covers the app the
  relay serves. List extra origins only if another site must call the relay.

## Repository layout

```
src/feature0/     Investigator/auditor flow (auth, study config, join, dashboard)
src/components/   Chat + audit UI (ChatBox, ChatHistory, Questionnaire, AuditFlow)
src/tools/        ConversationHandler, stores, study services, studyConfig, sessions
server/           Express relay
supabase/         SQL migrations + RLS policies
docs/             PRD, phase scopes, audit fix plan
```

## License

Apache-2.0 — see [`LICENSE`](LICENSE).
