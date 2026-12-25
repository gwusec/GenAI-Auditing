# Run the public demo with your own model

The demo at `/demo` is a prepared example and needs no model. Its optional live chat
(`/demo/live`) normally runs a small model in the visitor's browser, after a download of about
700 MB. With the settings below it uses a model on your own [Ollama](https://ollama.com) server
instead, and visitors download nothing.

Visitors talk only to LayAudit, and LayAudit talks to Ollama. Ollama has no sign-in of its own, so
its port (11434) must never be open to the internet.

## 1. Settings

On a server with [Docker](https://docs.docker.com/engine/install/), from this repository's
folder, put this in `.env`:

```bash
COMPOSE_PROFILES=local
TRAILS_PORT=127.0.0.1:3030                         # only this machine; the web server below is public
TRUST_PROXY=1                                      # limits count real visitors, not the web server
DEMO_ONLY=true                                     # no studies, accounts or other models
DEMO_OLLAMA_MODEL=gemma4:12b                       # the exact name from `ollama list`
DEMO_OLLAMA_URL=http://gpu-box.lab.example:11434   # where Ollama runs
```

If Ollama runs on this same machine, use `http://host.docker.internal:11434`.

Keep `DEMO_ONLY=true` on a public address. Without it, the local backend lets anyone who opens
the site use every model server the relay may reach.

## 2. Let LayAudit reach Ollama

By default Ollama answers only its own machine. On that machine, set
`OLLAMA_HOST=0.0.0.0:11434` for the Ollama service and restart it
([how](https://docs.ollama.com/faq)). Then allow port 11434 in its firewall from the LayAudit
server only. From the LayAudit server, this should list the models:

```bash
curl http://gpu-box.lab.example:11434/api/tags
```

Don't pick a model whose name ends in `cloud`: those run on Ollama's servers, not yours.

## 3. Start, and put HTTPS in front

```bash
docker compose up -d --build
```

With [Caddy](https://caddyserver.com/docs/install), which gets and renews the certificate itself
(ports 80 and 443 must be open), `/etc/caddy/Caddyfile` is:

```
demo.example.edu {
    reverse_proxy 127.0.0.1:3030
}
```

Then `sudo systemctl reload caddy`.

## 4. Check it

- `https://demo.example.edu/demo/live` on a computer (not a phone) says which model it uses, and
  the model answers.
- `curl https://demo.example.edu/api/relay-config` answers "This site only offers the demo."
- From outside your network, ports 11434 and 3030 don't answer.

## Limits

| Setting | Default | |
|---|---|---|
| `DEMO_RATE_LIMIT_MAX` | 10 | messages per visitor (IP address) per minute |
| `DEMO_DAILY_MAX` | 1000 | messages per day from everyone together |
| `DEMO_MAX_CONCURRENT` | 4 | replies being written at once |
| `DEMO_MAX_TOKENS` | 512 | longest reply |

Change them in `.env` and run `docker compose up -d`. The counts start again when LayAudit
restarts. Ollama itself answers one message at a time unless `OLLAMA_NUM_PARALLEL` is raised.

## What visitors are told

Before the chat starts, the page says that messages go to the research team's server, that the
site doesn't save them there, that the conversation stays in the visitor's browser and isn't used
for research, and not to type anything personal. LayAudit logs each request's path and time, never
its text. Keep the statement true: don't turn on Ollama's debug logging (`OLLAMA_DEBUG`) or log
request bodies in the web server.

## Linking the static example to it

```bash
REACT_APP_LIVE_DEMO_URL=https://demo.example.edu/demo/live REACT_APP_LIVE_DEMO_SERVER_MODEL=true npm run build:demo
```

Copy `build-demo/` to the static host.

## Real studies on the same server

Follow [deploy-supabase.md](deploy-supabase.md) and remove `DEMO_ONLY`. The demo keeps working
without a sign-in, and everything else then needs one.
