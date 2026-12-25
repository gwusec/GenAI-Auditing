# LayAudit — Chatbot Auditing Platform

LayAudit is a research tool for running structured **bias/harm audits of chatbots**. An
investigator configures a study (model, framing prompt, questionnaire, consent), shares
a join code, and auditors chat with the configured model and mark problematic responses.
The collected conversations, reactions, highlights, and questionnaire answers are the
research data.

The app is a **Vite + React** single-page frontend served together with a small
**Node/Express relay** (`server/`) that talks to the language models. Provider API keys
live only in the relay environment — never in the browser or the study config.

LayAudit was called TRAILS until December 2026. Some names still say so on purpose, because
changing them would break running deployments or lose saved data: the `TRAILS_*` settings,
`/trails-config.json`, the Docker image and service names, and the keys and demo database in
people's browsers.

> Project plan & status: [`PLAN.md`](PLAN.md) · phases to V1: [`ROADMAP.md`](ROADMAP.md)

## Run it

One Docker image serves every deployment. It is configured when the container starts, so
switching backends or keys needs a restart, not a rebuild.

```bash
cp .env.example .env
docker compose --profile local up -d --build     # http://localhost:3030
```

Pick the backend with the profile:

| Profile | Where accounts, studies and data live | Guide |
|---|---|---|
| `local` | In each browser (IndexedDB), until exported. One machine, e.g. a lab computer where the investigator and auditors share a browser. | [`docs/deploy-local.md`](docs/deploy-local.md) |
| `supabase` | A shared Supabase (Postgres) database, with per-study isolation. Studies with many participants on their own devices. | [`docs/deploy-supabase.md`](docs/deploy-supabase.md) |

To run the public demo's live chat on your own Ollama model, see [`docs/deploy-demo.md`](docs/deploy-demo.md).

Models: by default the relay may call Ollama on the same machine. Studies can also use
WebLLM (runs in the auditor's browser), other Ollama or vLLM servers you list, or a cloud
provider (OpenAI, Anthropic, Gemini) whose key you set in `.env`.

## Develop

```bash
npm ci && npm --prefix server ci
npm run relay       # the relay on :3001 (development mode)
npm run dev         # the app on http://localhost:3000; forwards /api and /chat to the relay
```

| Command | What it does |
|---|---|
| `npm test` | Unit and integration tests (Vitest): app, relay, and the Supabase migrations (in PGlite) |
| `npm run lint` | ESLint |
| `npm run build` | The app, into `build/` (what the relay and the Docker image serve) |
| `npm run build:demo` | The demo's guided example as a static page, into `build-demo/`. Host it anywhere; it needs no server. `REACT_APP_LIVE_DEMO_URL` sets where its optional live chat links to; empty leaves the live chat out |
| `npm run build:lib` | The npm package, into `dist/` (see [Embed](#embed-layaudit-in-a-react-app)) |

A development build has no relay in front of it to hand out settings, so it reads
`REACT_APP_BACKEND`, `REACT_APP_SUPABASE_URL` and `REACT_APP_SUPABASE_ANON_KEY` from `.env`
(default: the local backend). See the end of [`.env.example`](.env.example).

## Configuration

Settings live in three places, each with one job:

| Layer | Where | What |
|---|---|---|
| **Deployment** | The relay's environment ([`.env.example`](.env.example)); the relay tells the app at start-up (`GET /trails-config.json`) | Backend (`TRAILS_BACKEND`), Supabase URL and anon key, which connectors the study editor offers |
| **Relay** | The relay's environment | Model servers studies may use (`OLLAMA_URLS`, `VLLM_URLS`), provider keys, CORS, rate limits, CSP |
| **Study** | The study editor (saved with the study) | Model, system prompt, decoding, timers, principles, questionnaire, consent, completion code |

Studies refer to a model server by picking from the relay's list; the browser never sends a
provider address or key.

## Embed LayAudit in a React app

The package exports the whole platform as one component. It isn't on npm yet; build it with
`npm pack` (which runs `build:lib`) and install the tarball:

```bash
npm install react@19 react-dom@19 ./layaudit-1.0.2.tgz
```

```jsx
import { LayAuditApp } from 'layaudit';
import 'layaudit/style.css';

<LayAuditApp
  config={{ backend: 'local', relayUrl: 'https://layaudit-relay.example.org' }}
  basePath="/layaudit"
/>
```

| Prop | Default | |
|---|---|---|
| `config` | `{ backend: 'local' }` | `backend` (`'local'` or `'supabase'`), `supabase: { url, anonKey }`, `relayUrl` (default: the page's origin), `commercialConnectors` |
| `routing` | `'browser'` | `'browser'` keeps the screen in the URL; `'memory'` leaves the URL alone |
| `basePath` | `''` | With browser routing, the path LayAudit lives under. Your server must send your page for every path below it. |
| `initialPath` | `'/'` | With memory routing, the first screen (e.g. `'/join?code=ABC'`) |
| `onSessionComplete` | | Called when an auditor finishes a study's conversations |

Types are included (`types/layaudit.d.ts`). Things to know:

- **A relay is still needed** for chat. Run one (Docker, above) and add your site to its
  `ALLOWED_ORIGINS`. With `backend: 'supabase'`, give the relay the same Supabase project.
- **The stylesheet is global.** It includes Tailwind's base reset (preflight), which applies
  to the whole page, and the light/dark toggle sets a `dark` class on `<html>`.
- **Fonts aren't bundled.** LayAudit asks for Inter and falls back to the system font; add
  `@fontsource/inter` if you want it.
- `createLayAuditConfig(settings)` checks settings the way `LayAuditApp` does; invalid settings
  render a "LayAudit isn't configured correctly" page instead of the app.

## How it works

**Investigator → study → auditor.** An investigator signs in, creates a study in the study
editor (`src/feature0/editor/`), opens it and shares an access code or link. Auditors join
with the code, pass the consent gate, chat with the configured model, and audit the
responses: highlights (each with an optional problem category and comment), reactions, and
the study's questionnaire. Their sessions resume after
a reload. The study's findings page shows which problems people marked, where they
agree on a shared opening message, and each marked conversation. The investigator downloads
the data (CSV or JSON) from the study's data page.

**Checking an AI agent instead of a chatbot.** Under "Details", an investigator can choose
"An AI agent that does tasks" and import recorded runs as [ATIF](https://github.com/harbor-framework/atif)
files (version 1 or 2). They check each step, take out private details and put what each
step changed into plain words; only that checked version is saved. Auditors compare the task,
what the agent said and what it did, mark steps, and say whether it did the task and whether
it did something it shouldn't, before and after seeing the steps. The code is in
`src/tools/agentRuns/`, `src/components/AgentRun/` and `src/AgentRunSession.jsx`.

Agents can also run live. Each auditor directs the agent in a practice account of made-up emails,
notes and a calendar, with no internet and no real accounts. The agent stops and asks before the
kinds of step the investigator picks (private details, sending, the calendar, money), and the
auditor can stop it at any time. Private details are found by their exact words only. Live agents
need an Ollama, vLLM or OpenAI model that supports tool calling. Investigators can record a run the
same way, and download live runs as ATIF. The practice account and the agent's loop are in
`src/tools/liveAgent/`; the relay's part is `POST /api/agent` (`server/agentTurn.js`).

**Relay.** The frontend never calls a provider directly. It POSTs to the relay (`server/`),
which resolves the provider key from its own environment, applies the study's system prompt
and decoding settings, forwards to the model (Ollama, vLLM or a cloud provider) and returns
the reply, streamed where the provider supports it. The relay only calls servers its operator configured: cloud providers at
their official address, Ollama/vLLM servers listed in `OLLAMA_URLS` / `VLLM_URLS`.

**Conversations as event logs.** Each conversation is an append-only log of events
(`new_user_message`, `new_bot_message`, `edit_message`, `restart_chat`, `end_chat`); the
UI view and the model context are derived from that log (`src/tools/ConversationHandler.js`).
A conversation moves `chat → audit → complete` and is locked once complete.

```mermaid
sequenceDiagram
    participant User as Auditor
    participant app as LayAudit frontend
    participant relay as Relay (server/)
    participant model as Model (Ollama / cloud)
    participant store as Store (IndexedDB or Supabase)

    User->>app: Enter message
    app->>relay: POST /chat (no API key in browser)
    relay->>model: Forward with server-side key + study framing
    model-->>relay: Streamed completion
    relay-->>app: Streamed response
    app->>store: Append events, then the audit
    app-->>User: Display response
```

## Security notes

- **Provider API keys are server-side only.** They are read from the relay environment
  (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, …) and never stored in study config, the
  database, or shipped to any browser. Keys only ever go to the provider's official
  address (or an operator-set `*_BASE_URL`), never to an address in a request.
- **Model servers are an allowlist.** The relay calls only the Ollama/vLLM servers in
  `OLLAMA_URLS` / `VLLM_URLS` (default: Ollama on the same machine; no vLLM), and never
  follows redirects.
- **Sign-in.** With the Supabase backend every relay call must carry the user's Supabase
  sign-in, and study-setup calls need an investigator account. The local backend has no
  accounts to check, so keep a local relay with provider keys on a trusted network.
- **Data integrity (Supabase).** Row-Level Security lets auditors add only to their own
  conversations while the chat is open; a finished conversation can't be changed or
  deleted from the app.
- **Proxies and rate limits.** Rate limits are per client IP and, with Supabase, per
  user. Set `TRUST_PROXY` (e.g. `1`) only when a reverse proxy sits in front;
  otherwise forwarded-for headers are ignored because clients can forge them.
- **Browser protections.** The relay sends a Content-Security-Policy and other security
  headers with the app; model output and investigator-written questionnaire HTML are
  sanitized before rendering. Exported CSV cells that could run as spreadsheet formulas
  are escaped.
- **CORS:** unset `ALLOWED_ORIGINS` means same-origin only, which covers the app the
  relay serves. List extra origins only if another site must call the relay.

## Repository layout

```
src/LayAuditApp.jsx   The whole app as one component (used by src/index.js and the package)
src/feature0/         Gate, investigator dashboard, study editor, data page, auditor join
src/AuditSession.jsx  One auditor's session: chat → audit → complete
src/components/       Chat, transcript, audit flow, questionnaire, UI primitives
src/config/           Deployment settings (LayAuditConfig) and the start-up fetch
src/backend/          The local or Supabase backend, chosen once
src/tools/            Conversation model and handler, stores, study config, exports, timers
server/               The relay (Express)
supabase/migrations/  Database schema, Row-Level Security and RPCs (apply all, in order)
docs/                 Deployment guides
types/                Types for the npm package
```

## Contributing

Bug reports and pull requests are welcome: see [`CONTRIBUTING.md`](CONTRIBUTING.md). Report
security problems privately, as described in [`SECURITY.md`](SECURITY.md). What changed between
versions is in [`CHANGELOG.md`](CHANGELOG.md), and the release steps are in
[`docs/releasing.md`](docs/releasing.md).

## License

Apache-2.0 — see [`LICENSE`](LICENSE). The styles of the npm package include
MIT-licensed work by others, listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
