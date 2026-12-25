# Changelog

Notable changes to LayAudit, for people who run the app or use the npm package.
Versions follow [Semantic Versioning](https://semver.org).

## Unreleased

The tool is now called LayAudit (it was TRAILS). Settings, saved data and Docker names are unchanged.

- Studies can use recorded runs of an AI agent in place of a chatbot. Investigators import ATIF files
  and take out private details; auditors mark steps and give their opinion before and after seeing
  them. Existing studies, and their settings hashes, don't change.
- Studies can also let auditors direct a live agent in a made-up practice account. It asks before the
  steps the investigator picks and can be stopped. Needs an Ollama, vLLM or OpenAI model that
  supports tool calling. New relay route `POST /api/agent`, limited by `AGENT_RATE_LIMIT_MAX`.

The first public release of the npm package, named `layaudit`.

- The whole platform as one React component, `LayAuditApp`, with `createLayAuditConfig` to check
  settings, a stylesheet, and TypeScript types.
- Two backends: `local` (data stays in the browser) and `supabase` (a shared database).
