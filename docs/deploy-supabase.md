# Deploy LayAudit with the Supabase backend

With the Supabase backend, accounts, studies and collected data live in a shared Postgres
database ([Supabase](https://supabase.com): database, sign-in and Row-Level Security).
Auditors join from their own devices with an access code and no account; investigators sign
in and see only their own studies' data. The relay checks every caller's Supabase sign-in.

For a single computer without a database, use the [local backend](deploy-local.md).

## 1. Get a Supabase project

**Hosted:** on [supabase.com](https://supabase.com), create a project (pick a region near your
participants) and wait for it to start.

**Self-hosted** (data never leaves your servers), with Supabase's own Docker setup:

```bash
git clone --depth 1 https://github.com/supabase/supabase
cd supabase/docker
cp .env.example .env
```

Before starting it, edit `supabase/docker/.env`:

- `POSTGRES_PASSWORD`, `DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD`: your own values.
- `JWT_SECRET`: a long random secret, then generate `ANON_KEY` and `SERVICE_ROLE_KEY` from it
  ([Supabase guide](https://supabase.com/docs/guides/self-hosting/self-hosted-auth-keys)).
  The values in `.env.example` are public demo keys.
- `SITE_URL` / `API_EXTERNAL_URL`: the addresses of LayAudit and of this Supabase.
- `ENABLE_ANONYMOUS_USERS=true` (auditors join anonymously).

Then `docker compose up -d`. Studio and the API are on http://localhost:8000. See
[Self-hosting with Docker](https://supabase.com/docs/guides/self-hosting/docker).

## 2. Apply the migrations

Run **every** file in `supabase/migrations/`, in order. The app needs all of them.

| File | Adds |
|---|---|
| `0001_init.sql` | Tables (`profiles`, `studies`, `study_members`, `access_codes`, `conversations`, `message_reactions`) with Row-Level Security: investigators see their studies' data, auditors only their own |
| `0002_auth_glue.sql` | A profile for each new user (anonymous ones too); `redeem_access_code`, so an auditor can join without reading the codes table |
| `0003_lifecycle_sessions_provenance.sql` | Study status `draft` / `open` / `closed` (only open studies can be joined), `auditor_sessions`, conversation provenance, stricter write checks |
| `0004_append_chat_event.sql` | `append_chat_event`: adds one chat event at a time, so two tabs or a retry can't overwrite each other |
| `0005_idempotent_session_progress.sql` | Session progress counted from completed conversations, so a repeated callback can't advance it twice |
| `0006_data_integrity.sql` | Auditors change only their own conversations, only while the chat is open; `complete_conversation` saves the audit and locks the conversation in one step; config-hash columns; reactions can't be edited |
| `0007_research_data.sql` | Sessions say whether they were a preview; `study_config_versions` keeps a copy of the settings behind each config hash; a retried chat event is stored once |
| `0008_study_access.sql` | Participants can't read the system prompt, seed prompt or model address, and get the completion code only after completing a conversation; closing a study stops new conversations and messages; saved messages can't be rewritten |

Either way works:

- **SQL editor** (Studio → SQL Editor): paste and run each file, in order.
- **psql**, from this repository's folder:
  ```bash
  for f in supabase/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f" || break; done
  ```
  `DATABASE_URL` is the connection string from Project Settings → Database (hosted), or
  `postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/postgres` (self-hosted).

`0006`, `0007` and `0008` are safe to run again. An existing deployment needs only the files it hasn't run yet. In Studio's Table editor you should now see the tables above plus
`auditor_sessions`.

**Updating a running deployment to `0008`:** first deploy the new app version with
`SUPABASE_SERVICE_ROLE_KEY` set, then run `0008`. The app works in between. In the other order,
participants can't load the study until the new version is running.

## 3. Sign-in settings

In Supabase: **Authentication → Sign In / Providers**:

- **Allow anonymous sign-ins: on.** Required; this is how auditors join with just a code.
- **Confirm email:** if on, investigators must click an emailed link, which needs working
  email (Authentication → Emails / SMTP; required when self-hosting). For a trial you can turn
  it off.

## 4. Run LayAudit

You need the project's URL, **anon (public)** key and secret **service_role** key: Project
Settings → API (self-hosted: `http://localhost:8000`, `ANON_KEY` and `SERVICE_ROLE_KEY`). The
relay uses the service_role key to look up a study's model and instructions, so participants
can neither see nor change them. It bypasses all database rules: set it only on the server,
never in a `REACT_APP_` setting.

In `.env` (copied from [`.env.example`](../.env.example)):

```bash
COMPOSE_PROFILES=supabase
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service_role key>
```

```bash
docker compose up -d --build      # http://localhost:3030
```

The log should say `Backend: supabase; sign-in checks: on (Supabase)`. The relay hands the
URL and anon key to browsers at start-up; changing them needs `docker compose up -d`, not a
rebuild.

**Self-hosted Supabase on the same computer:** browsers reach it at `http://localhost:8000`,
but inside the LayAudit container "localhost" is the container itself. Set both addresses:

```bash
SUPABASE_URL=http://host.docker.internal:8000     # for the relay
SUPABASE_PUBLIC_URL=http://localhost:8000         # for browsers
```

Models are set up as for the local backend: see
[Choose models](deploy-local.md#4-choose-models).

## 5. Check it works

1. Open LayAudit → **I'm an investigator** → create an account → create a study → **Open** it
   → generate an access code.
2. In a private window: **I have an access code** → enter it → chat → end the conversation
   and complete the audit.
3. In Studio's Table editor, rows appear in `profiles`, `studies`, `study_members`,
   `access_codes`, `auditor_sessions` and `conversations`.
4. A second investigator account can't see the first one's study.

## Going to production

- Put LayAudit (and a self-hosted Supabase) behind HTTPS, e.g. with Caddy or nginx, and set
  `TRUST_PROXY=1` so rate limits see real client addresses. Use the https Supabase address.
- Leave `ALLOWED_ORIGINS` empty (same-origin only) unless another site embeds LayAudit.
- List exactly the model servers studies may use in `OLLAMA_URLS` / `VLLM_URLS`
  (`OLLAMA_URLS=none` if there is no Ollama).
- Self-hosted: replace every demo secret, keep Postgres off the public internet, configure
  SMTP, and back up the database volume.

### On Render or a similar host

Deploy the repository's `Dockerfile` as a web service with health check path `/api/health`,
and set these environment variables (the host sets `PORT`):

```bash
TRAILS_BACKEND=supabase
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service_role key>   # secret
TRUST_PROXY=1             # one proxy in front of the service
OLLAMA_URLS=none          # a hosted service usually has no Ollama
COMMERCIAL_CONNECTORS=true
OPENAI_API_KEY=...        # the providers your studies use
```

## Without Docker

Node 22 or later:

```bash
npm ci && npm --prefix server ci
npm run build
TRAILS_BACKEND=supabase SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_ANON_KEY=<anon key> \
SUPABASE_SERVICE_ROLE_KEY=<service_role key> \
  node server/server.js     # http://localhost:3000
```

## Good to know

- **Row-Level Security is on for every table.** A query that unexpectedly returns nothing is
  usually a policy doing its job; check the user's role in `study_members`.
- **Closing a study** stops new participants, new conversations and new messages. People in the
  middle can still end their chat and answer the questions.
- **What participants can still see:** a model that runs in their browser (WebLLM) needs its
  instructions there, so those studies can't hide them. Chat events are also saved from the
  browser, so a determined participant could add a made-up reply to their own conversation.
- **Access codes** are compared upper-case.
- **The data model:** an investigator owns studies; `study_members` gives per-study roles, so
  one account can investigate one study and audit another. `auditor_sessions` group an
  auditor's conversations in a study. Each conversation is an append-only event log plus its
  audit, the model settings it ran with, and the hash of the study config.
