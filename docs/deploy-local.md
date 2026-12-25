# Deploy LayAudit with the local backend

With the local backend, accounts, studies and collected data stay **in the browser** (IndexedDB)
until someone exports them. It suits one computer, e.g. a lab machine where the investigator
sets up a study and auditors take turns in the same browser. There is no accounts server, so
anyone who can open the page can use it: keep it on a trusted network, especially if you set
provider API keys.

Investigator passwords are stored as salted hashes, but they don't lock the data: anyone who
can use this computer account can open the browser's saved studies and conversations. Give the
lab computer its own login, and export and clear the data when a study ends.

For studies with participants on their own devices, use the
[Supabase backend](deploy-supabase.md).

## 1. Install Docker

- **Mac / Windows:** [Docker Desktop](https://docs.docker.com/desktop/). Start it before the
  commands below.
- **Linux:** [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin.

Check with `docker compose version`.

## 2. Configure

From this repository's folder:

```bash
cp .env.example .env
```

The defaults run the local backend on http://localhost:3030 (`COMPOSE_PROFILES=local`,
`TRAILS_PORT=3030`). Every setting is described in [`.env.example`](../.env.example).

## 3. Start

```bash
docker compose up -d --build
```

Open http://localhost:3030. Other commands:

| | |
|---|---|
| Stop | `docker compose down` |
| Apply a changed setting in `.env` | `docker compose up -d` (no rebuild needed) |
| Update after pulling new code | `docker compose up -d --build` |
| See the relay's log | `docker compose logs -f` |

The log's first lines say which backend runs and which model servers studies may use.

## 4. Choose models

A study picks its model in the study editor, from what the relay allows:

- **Ollama on this computer** (the default). Install [Ollama](https://ollama.com/download)
  and download a model, e.g. `ollama pull llama3.1`. Investigators can also download models
  from the study editor (`ALLOW_OLLAMA_PULL`). On Linux, start Ollama with
  `OLLAMA_HOST=0.0.0.0` so the container can reach it.
- **Other Ollama or vLLM servers:** list them in `OLLAMA_URLS` / `VLLM_URLS`
  (comma-separated). Setting `OLLAMA_URLS` replaces the default; include
  `http://host.docker.internal:11434` to keep this computer's Ollama.
- **OpenAI, Anthropic, Gemini:** set the provider's key in `.env` (e.g. `OPENAI_API_KEY`).
  Keys stay in the relay. Docker Compose offers these providers in the study editor
  (`COMMERCIAL_CONNECTORS=true`).
- **WebLLM:** the model runs in the auditor's browser (needs WebGPU, e.g. a recent Chrome or
  Edge) and is downloaded from Hugging Face on first use. Nothing goes through the relay.

## 5. Run a study

1. **Investigator:** open the app, choose **I'm an investigator** and create an account (it
   lives in this browser). Create a study, pick its model and questionnaire, then **Open** it
   and generate an access code.
2. **Auditors:** in the same browser, choose **I have an access code** and enter it. Each
   person who joins is recorded as a separate participant. When someone finishes, they choose
   **Exit** so the next person can join. Sign out as the investigator first.
3. **Data:** on the study's data page, download CSV or JSON. Export regularly: clearing the
   browser's site data deletes everything.

Browser storage belongs to one address: `http://localhost:3030` and `http://127.0.0.1:3030`
are separate, so always use the same one.

## Without Docker

Node 22 or later:

```bash
npm ci && npm --prefix server ci
npm run build
TRAILS_BACKEND=local node server/server.js     # http://localhost:3000
```

The relay doesn't read `.env` itself: pass settings as environment variables (same names as
in `.env.example`).

## On a computer without internet

Build the image where you have internet, for the other computer's CPU, and carry it over:

```bash
docker buildx build --platform linux/amd64 -t trails --load .   # or linux/arm64
docker save trails | gzip > trails.tar.gz
```

On the other computer, with this repository's `docker-compose.yml` and your `.env`:

```bash
gunzip -c trails.tar.gz | docker load
docker compose up -d
```

Ollama models must be downloaded on that computer too (or copied from `~/.ollama`).

## Troubleshooting

- **"Couldn't reach the model server":** the relay can't reach the model server. Check `ollama list` on the host, `OLLAMA_URLS`, and (Linux) `OLLAMA_HOST=0.0.0.0`.
- **Port already in use:** change `TRAILS_PORT` in `.env`.
- **"LayAudit isn't configured correctly":** the page lists the problem; fix the setting in
  `.env` and run `docker compose up -d`.
