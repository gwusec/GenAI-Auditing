# LayAudit — Project Plan (single source of truth)

**Last updated:** 2026-07-10 · **Branch:** `audit-fixes` · **Tests:** 232 passing · `vite build` clean · `node --check` OK

> Sequencing of remaining work lives in **`ROADMAP.md`** (9 phases to V1). Cross-cutting
> technical decisions and aging risks are in **§9–§10** below.

LayAudit was called TRAILS until 2026-12-25 (README: which names stay).

This is the **one** living plan for the LayAudit chatbot-audit web app. It replaces the
previously scattered set of docs (the old `PLAN.md`, `docs/PRD.md`, `docs/AUDIT-FIX-PLAN.md`,
the `docs/phase-*-scope.md` scope docs, `QA-findings.md`, `FIX-PLAN.md`, and the `PHASE0–4.md`
execution logs) — all of which are consolidated here and removed. The separate
"TRAILS-Agents" (agent-trajectory auditing) exploration has been removed from this repo
entirely; it is a different product and not in scope here.

Everything below reflects the **actual state of the code**, which is well ahead of the
old phase tables. When in doubt, trust this document and the test suite.

---

## 1. What this product is

A tool for running **human audits of chatbots**. An *investigator* configures a study
(which model, how the conversation starts, time/turn limits, what evaluation methods to
collect), and *auditors* — often anonymous, recruited in bulk — chat with the model under
that configuration and evaluate it (reactions, span highlights, a questionnaire). The
investigator then reviews and exports the collected data.

**Success bar:** 2–3 external groups run 1–2 studies each, ~6 months after first release.
That disciplines scope toward solid self-hosting + docs over breadth.

---

## 2. Architecture snapshot

- **Frontend:** React 19 + **shadcn/ui (Radix + Tailwind)**, built with **Vite** (migrated off CRA; MUI retired in Phase 1B). Event-sourced
  conversation model; no react-router (state-based routing via `Feature0Shell`).
- **One entry path:** `src/index.js` → `<Feature0Shell>` (gate → dashboard / auditor / demo). The
  standalone app was retired in cleanup phase C2 (2026-11-16).
- **Relay:** Node/Express `server/server.js` — holds provider keys server-side, proxies to
  the chosen backend, streams tokens over SSE. Pure helpers in `server/relayHelpers.js`.
- **Backend data:** Supabase (Auth + Postgres + RLS). Migrations `0001`–`0004` applied and
  verified live. Local mode uses IndexedDB (Dexie); the store/auth/studies/sessions layers
  are seams with Mock + Supabase implementations behind a factory.
- **Connectors:** public build offers **Ollama** + **WebLLM** only; commercial providers
  (OpenAI/Anthropic/Gemini/vLLM) unlock in a self-hosted build via
  `REACT_APP_COMMERCIAL_CONNECTORS`. WebLLM runs fully in-browser (WebGPU), bypassing the relay.

---

## 3. Requirement catalog (folded in from the PRD)

Priority: **MVP** (must-have for first release) · **V1** · **Later** (not scheduled).
Status: ✅ done · 🟡 partial · ⬜ not started.

### SC — Study configuration
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| SC-1 | Create/edit a study; saved config fully determines the auditor experience | MVP | ✅ |
| SC-2 | Conversation-control modes: seed_prompt / fixed_first_turn (scripted → Later) | MVP | ✅ |
| SC-3 | Model config: provider, model id, system prompt, decoding params | MVP | ✅ |
| SC-4 | Per-conversation + overall time/turn limits | MVP | 🟡 (UI-enforced; server-side pending — see MOD-4) |
| SC-5 | Number of conversations per auditor (N) | MVP | ✅ |
| SC-6 | Enable evaluation methods independently (reactions / questionnaire / highlighting) | MVP | ✅ |
| SC-7 | Author the questionnaire (visual tier + raw-JSON escape hatch, validated) | MVP | ✅ |
| SC-8 | Bundled templates (≥1 fairness, ≥1 bias) | MVP | ✅ |
| SC-9 | Optional consent text (shown + recorded) | MVP | ✅ |
| SC-10 | Generate access code / join link | MVP | ✅ |
| SC-11 | Study lifecycle (open / closed) | MVP | ✅ |
| SC-12 | Two-model comparison (Arena) | V1 | ⬜ |
| SC-13 | Capture launch URL params (opt-in) | MVP | ✅ |

### AUD — Auditor experience
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| AUD-1 | Anonymous join via code/link, no account | MVP | ✅ |
| AUD-2 | Optional account; sessions associate with it | MVP | 🟡 (anonymous works; account-upgrade not surfaced in UI) |
| AUD-3 | Consent gate when configured | MVP | ✅ |
| AUD-4 | Live chat under config; visible time/turns; limits stop cleanly | MVP | 🟡 (chat/streaming ✅; **timer currently not firing** — bug, see §6 C/D; server-side limits = MOD-4) |
| AUD-5 | Turn-level reactions when enabled | MVP | ✅ |
| AUD-6 | End-and-audit (questionnaire + span highlights + explanations) | MVP | ✅ |
| AUD-7 | Multiple conversations then finish at N | MVP | ✅ |
| AUD-8 | Resume in-progress session after refresh | MVP | 🟡 (study re-entry ✅; in-progress audit state lost on mid-audit refresh) |
| AUD-9 | Blind pairwise choice (Arena) | V1 | ⬜ |
| AUD-10 | Completion handoff (Prolific redirect/code) | Later | ⬜ |

### EVAL — Evaluation data capture
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| EVAL-1 | Capture turn reactions | MVP | ✅ |
| EVAL-2 | Capture questionnaire responses keyed to conversation | MVP | ✅ |
| EVAL-3 | Capture span annotations with stable offsets + quoted text | MVP | ✅ |
| EVAL-4 | Span category taxonomy | Later | ✅ |
| EVAL-5 | Capture pairwise preference (Arena) | V1 | ⬜ |
| EVAL-6 | Conversation as append-only event log | MVP | ✅ |

### DASH — Investigator dashboard & data
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| DASH-1 | Session/conversation list with status | MVP | ✅ |
| DASH-2 | Per-session drill-down | MVP | ✅ |
| DASH-3 | Basic aggregate graphs | MVP | ✅ |
| DASH-4 | Export all data as tidy/long CSV + JSON | MVP | ✅ |
| DASH-5 | Near-real-time observability | Later | ⬜ |
| DASH-6 | Richer in-app analysis | Later | 🟡 (findings page done; charts and analysis across studies not started) |

### MOD — Models & relay
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| MOD-1 | Server-side model access; no key in the browser | MVP | ✅ |
| MOD-2 | Supported providers at launch (Ollama, vLLM, OpenAI, Anthropic, Gemini) | MVP | 🟡 (all routable; public build = Ollama + WebLLM; vLLM path not yet formally tested/documented) |
| MOD-3 | Apply per-study system prompt + decoding to each call | MVP | ✅ |
| MOD-4 | Enforce time/turn limits server-side | MVP | 🟡 (per-session request ceiling ✅; per-conversation turn/time still UI-only) |
| MOD-5 | Parallel dispatch for Arena | V1 | ⬜ |
| MOD-6 | Image generation via relay | Later | ⬜ |
| MOD-7 | Per-study & per-session request-count ceilings | MVP | ✅ |
| MOD-8 | Per-request BYO key (hosted demo), in-memory only | MVP | 🟡 (relay supports it; largely superseded by the connector-gating decision) |

### SEC — Accounts, roles & isolation
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| SEC-1 | Investigator accounts | MVP | ✅ |
| SEC-2 | Anonymous auditor sessions | MVP | ✅ |
| SEC-3 | Per-study roles/membership (no global role) | MVP | ✅ |
| SEC-4 | Data isolation via Postgres RLS | MVP | ✅ (cross-investigator isolation verified live) |
| SEC-5 | Image storage under isolation | Later | ⬜ |

### DEP — Deployment
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| DEP-1 | Turnkey self-host (Docker: frontend + relay + Supabase) | MVP | ✅ |
| DEP-2 | Local / no-backend trial mode (IndexedDB) | MVP | ✅ (conversations/timer are global, not study-scoped — known limitation) |
| DEP-3 | Hosted demo instance (throwaway data, guardrails) | MVP | 🟡 |
| DEP-4 | Publishable npm component | V1 | ⬜ |
| DEP-5 | Multi-language UI | Later | ⬜ |

### UX — Experience & visual design
| ID | Requirement | Pri | Status |
|----|-------------|-----|--------|
| UX-1 | Cohesive visual design system | V1 | 🟡 (teal theme, light/dark, SurveyJS bridged — done; full sweep pending) |
| UX-2 | Smooth auditor flow with preserved state | V1 | 🟡 |
| UX-3 | Considered interaction states (loading/empty/error/streaming/countdown) | V1 | 🟡 |
| UX-4 | Polished core interactions; SurveyJS styled to app | V1 | 🟡 |
| UX-5 | Responsive, clean layout | V1 | ⬜ |

---

## 4. Status by category

Three lenses — **Frontend**, **Backend**, **Features** — across the product areas.
Each cell: what's done → what remains.

### 4.1 Frontend

| Area | Done | Remaining |
|------|------|-----------|
| **Global** | Design system (**Tailwind + shadcn/ui**: teal accent as CSS-variable tokens in `index.css`, light+dark via `.dark` class, persisted toggle in `theme.js`, SurveyJS bridged via `--sjs-*` → the same tokens); `Feature0Shell` state routing; chat redesign (avatars, slim bubbles, typing indicator, entrance animation); footer-clipping + autofill-styling fixes | UX-rework steps 2–6 (auditor chat polish → investigator wizard polish → responsive/a11y); floating "personal info" tooltip bubbles bug; broader polish |
| **Setup** | `StudyConfigForm` (collapsible sections, minutes-based timers, provider picker, reaction toggles, consent); `OllamaConnectorPanel` + `WebLLMConnectorPanel`; `QuestionnaireAuthor` (visual + raw-JSON); `StudySetup`; bundled fairness/bias templates | Fully retire legacy `SurveyMaker`; dashboard "Create & set up" button clipped at card edge |
| **Chatbot** | `ChatBox`/`ChatMessages`/`MessageForm`/`ChatHistory`, `LoadingDots` typing indicator, streaming bubble, timer countdown/warnings, teal user bubbles, safety notices | Floating tooltip-bubble bug; UX polish pass (step 2) |
| **Audit** | Inline turn reactions; `AuditFlow` (span-highlight step + SurveyJS questionnaire); `Questionnaire`; `FinalAssessment`; gating via `auditPlan` — verified live | Reactions wrongly render on the audit transcript; ~1-char highlight boundary; 8-step tutorial too long; legacy `AuditForm` still present as fallback |
| **Dashboard** | `StudyDashboard` (study cards: create/configure/preview/data); `StudyData` (aggregates, per-conversation list, CSV/JSON download) | Richer analysis (DASH-6, Later); realtime (DASH-5, Later); button-clip fix |
| **Users** | `InvestigatorAuth` (sign in/up); `AuditorJoin` (code entry, `?code=` prefill); `Feature0Gate` (three entries); autofill styling fix | Surface optional auditor account-upgrade (AUD-2) |
| **Auditor** | `ConsentGate`; demo mode; resume-from-localStorage re-entry; consent not re-prompted after refresh | Deep resume of in-progress audit (AUD-8); PREVIEW needs two clicks; tutorial length |
| **Investigator** | Dashboard cards, `StudySetup`, `previewStudy` path, open/close gated on config validity | Minor wizard polish; double-check no leftover auditor-language in investigator screens |

### 4.2 Backend

| Area | Done | Remaining |
|------|------|-----------|
| **Global** | Express relay; SSE streaming (Ollama + OpenAI-compatible); fail-closed CORS; `createRateCeiling`; `relayHelpers` | Relay supertest coverage for new endpoints (deferred); set `ALLOWED_ORIGINS` at deploy |
| **Setup** | `/api/list-models`, `/api/test-model`, `/api/test-api-key`, `/api/ollama/models`, streamed `/api/ollama/pull`, `/api/ollama/api/tags`; `SupabaseStudyService` + studies RLS | Retire the static `/api/webllm/models` endpoint (superseded by client catalog); formally test/document vLLM (MOD-2) |
| **Chatbot** | `/chat` routing (ollama / api providers); `resolveDecoding` + `ensureSystemMessage` (P3); server-side keys via env (MOD-1); per-session request ceiling (MOD-7); SSE; WebLLM handled client-side | Server-side per-conversation turn/time enforcement (MOD-4); close out MOD-8 BYO-key |
| **Audit** | Event-sourced `conversations.chat_events` (jsonb); `message_reactions`; `append_chat_event` RPC (0004); audit stored on conversation | Span category taxonomy (EVAL-4, Later) |
| **Dashboard** | `SupabaseStore` reads under RLS; `export/` projection (tidy CSV+JSON, single source); `summarize` | Realtime + richer queries (DASH-5/6, Later) |
| **Users** | `SupabaseAuthProvider` (incl. anonymous); `study_members` roles; RLS isolation (0001); `redeem_access_code` RPC (0002/0003); profile auto-provision | Rotate committed self-host `JWT_SECRET`/anon key; document the two Supabase dashboard toggles |
| **Auditor** | `auditor_sessions` (0003); redeem gate (study must be OPEN); consent/launch/progress columns; append-only events verified live with an anonymous auditor | Persist in-progress audit state for deep resume (AUD-8) |
| **Investigator** | `SupabaseStudyService` CRUD; status `draft|open|closed`; provenance columns; config versioning | One-time scrub of any legacy stored keys (if present) |

### 4.3 Features (cross-cutting behavior)

| Area | Done | Remaining |
|------|------|-----------|
| **Global** | Self-host docker-compose (app+relay+Supabase); local IndexedDB mode; config versioning + provenance (D9); connector public-gating | Hosted-demo guardrails (DEP-3); resolve `npm audit` vulnerabilities |
| **Setup** | Control modes (SC-2), model config (SC-3), limits (SC-4), N (SC-5), method toggles (SC-6), consent (SC-9), crypto access codes (SC-10), lifecycle (SC-11), launch capture (SC-13), templates (SC-8) | Arena two-model config (SC-12, V1) |
| **Chatbot** | Control-mode seeding at conversation creation; timers; streaming; P3 framing reaches the model (verified live); connectors (Ollama select/pull, WebLLM in-browser) | Server-side limit enforcement (MOD-4); Arena parallel dispatch (MOD-5, V1) |
| **Audit** | Reactions (EVAL-1), questionnaire (EVAL-2), spans w/ hardened offsets (EVAL-3/D6), append-only log (EVAL-6), finish at N (AUD-7) — verified live | Deep resume (AUD-8); span taxonomy (EVAL-4, Later); pairwise capture (EVAL-5, V1) |
| **Dashboard** | List+status, drill-down, aggregates, tidy export (DASH-1..4) — verified live; one projection → CSV+JSON round-trip tested; questionnaire-export bug fixed | Realtime + richer analysis (DASH-5/6, Later) |
| **Users** | Accounts, anonymous, per-study dual roles (investigator on A + auditor on B), RLS isolation (SEC-1..4) verified | Optional auditor account-upgrade flow (AUD-2) |
| **Auditor** | Anonymous join, consent record, multi-conversation, basic resume — verified live | Deep in-progress-audit resume (AUD-8); Prolific handoff (AUD-10, Later) |
| **Investigator** | Full loop: create → configure → preview → open/close → view/export data — verified live | Arena setup (V1) |

### 4.4 Others (don't fit a single area)

- **Security / deploy hardening:** rotate the committed self-host `JWT_SECRET`/anon key;
  public-deploy checklist (set `ALLOWED_ORIGINS`, review rate limits); one-time scrub of any
  stored provider keys.
- **Dependencies:** `npm audit` reports 15 vulnerabilities (9 moderate / 3 high / 3 critical),
  mostly transitive — triage before public deploy.
- **Legacy cleanup:** remove the legacy `AuditForm` + `SurveyMaker` once the new flow is the
  only path; delete the dead `src/tools/llm/` stub and empty `src/lib.js`; retire the static
  `/api/webllm/models`.
- **Testing:** add relay supertest coverage for the new Ollama endpoints (deferred).

---

## 5. Remaining work — prioritized

**Before a public deploy (blocking):**
1. Rotate the committed self-host `JWT_SECRET` / anon key; scrub any stored provider keys.
2. Set `ALLOWED_ORIGINS` and review rate limits for the deploy target.
3. Triage `npm audit` (3 critical / 3 high).
4. Enable the required Supabase Auth toggles: **disable email confirmation** + **enable
   anonymous sign-ins** (needed for the auditor flow).

**MVP polish (should-do):**
5. Server-side enforcement of per-conversation turn/time limits (MOD-4).
6. Deep resume of an in-progress audit (AUD-8): persist highlights + partial questionnaire.
7. QA/UX bug sweep: reactions-on-transcript, ~1-char highlight boundary, floating tooltip
   bubbles, two-click PREVIEW, **rework the tutorial** (condense the multi-step tutorial into
   a short, skippable, once-per-session flow — stop re-prompting at every audit sub-step; see
   the Phase 1B QA finding B2 in §7), dashboard button clip, DEP-2 study-scoped local
   timer/conversations.
8. Legacy cleanup (AuditForm/SurveyMaker/`llm` stub/`lib.js`/static webllm endpoint).

**V1 (Phase F):**
9. UX-rework steps 2–6 (UX-1..5): auditor chat polish → investigator wizard polish →
   responsive + a11y sweep.
10. Arena: two-model config (SC-12), blind pairwise (AUD-9), preference capture (EVAL-5),
    parallel dispatch (MOD-5).
11. Publishable npm component (DEP-4).

**Later (Phase G, not scheduled):** image gen + annotation (MOD-6/SEC-5); realtime +
richer analysis (DASH-5/6); span taxonomy (EVAL-4); Prolific completion loop (AUD-10);
i18n (DEP-5).

> A larger enhancement backlog was captured on 2026-07-10 — see **§6** below.

---

## 6. Planned enhancements — 2026-07-10 backlog

Captured from a review session. Item numbers **[n]** match the source list. Grouped by
theme and cross-referenced to the requirement catalog (§3); **NEW** marks scope beyond the
current PRD. Several items imply real design decisions (flagged) before implementation.

### A. Roles, profiles & assignment  (NEW — extends SEC-1/2/3, AUD-2)
The biggest architectural theme: make **auditor** and **investigator** two *profiles a single
account can hold*, not two separate account types.
- **[6] Two profiles per account.** Every account has an **auditor** profile; investigators
  additionally have an **investigator** profile. Auditor-only accounts see only the auditor
  side. Separate landing screen per profile.
- **[2] Investigator-as-auditor without signing out.** An investigator can take/audit studies
  under their auditor profile — a profile switch, not an account switch.
- **[5] Auditor accounts.** Auditors can register a real account (email/password), not only
  join anonymously by access code (AUD-2). Anonymous join stays supported.
- **[7] Study assignment.** An investigator assigns a study to an auditor by **username or
  email**; it then appears on that auditor's dashboard as "assigned to audit."
- *Design note:* needs a data-model change (per-user profiles + assignment table) and RLS
  updates; touches Users/Auditor/Investigator across all three lenses.

### B. Landing screens & dashboards  (NEW — extends DASH-1/2/3/6)
- **[6] Role-specific landing screens.** Investigator: studies they **created** + studies
  they're **assigned / auditing / completed**. Auditor: studies **assigned** + **completed**.
- **[4] "Live conversations" tab.** A view of what conversations people are currently having
  in a study (browse ongoing / collected conversations).
- **[8] Personal analytics dashboards.** Auditor: analysis of their own audit activity.
  Investigator: per-study combined analysis + graphs across all audits of their study.

### C. Setup / study-config rework  (extends SC-4/6/7/8, UX-1)
- **[1] Setup screen reorganization** — another major UI rework; more organized layout.
  **Done 2026-12-11:** grouped sections with ✓ / problem counts, sub-cards, Back / Next, a
  Questionnaire section, and Review & share with a one-page summary.
- **[20] Audit-question builder.** Question setup is out of proportion (title bar + questions
  oversized); add **multi-page** questionnaires; design a proper in-app survey maker for setup.
  **Done 2026-12-11:** compact rows, page tabs, move / duplicate, choices keep their values,
  dropdown / yes-no / number, and a live preview; `survey-core` only.
- **[21] More template questionnaires** beyond the fairness/bias pair (SC-8).
- **[16] Editable principles + sidebar message.** Add/remove the conversation "principles";
  add/remove the sidebar guidance message (e.g. "on average a user needs ~7 messages").
- **[15] Timer config.** Timer is **currently not working** (bug); add on/off + better config
  (relates to SC-4 / AUD-4 / MOD-4).

### D. Chatbot UX & behaviour  (extends AUD-4, EVAL-6, UX-2/3)
- **[14] Collapsible sidebar.**
- **[13] Interrupted streaming.** Define + implement what happens when a streaming reply is
  **stopped mid-way**: how the partial message is stored (append-only event log, EVAL-6).
  Needs a clear data contract + test.
- **[15] Timer** (see C) — the runtime countdown itself isn't firing.
- **[16] Principles / sidebar message** (see C) — the runtime rendering side.

### E. Audit & highlighting  (bugs + extends EVAL-3) — [17]–[19] done 2026-12-12 (ROADMAP Phase 4)
- **[17] Highlighting is broken.** Overlapping highlights aren't visually distinguishable;
  add an **optional comment per highlight**; multi-point (multi-span) highlighting doesn't
  highlight correctly.
- **[18] Condensed long highlights.** Long highlights condense at the top; show the full text
  on hover.
- **[19] Click-to-scroll.** Clicking a highlight at the top scrolls the chat to bring that
  span into focus.
- **[20] Audit screen sizing** (see C) — proportions of the questions view need fixing.
  **Done 2026-12-11:** smaller questionnaire text, and a progress bar for multi-page questionnaires.

### F. Connectors & packaging  (extends MOD-2, DEP-4)
- **[3] Remote auditors.** Today it assumes investigator + auditor share one machine. When
  they're on **different machines**, the auditor needs their own model access — pull Ollama
  models or use WebLLM **from the auditor side**. Surface model setup/pull in the auditor flow.
- **[11] Robust cloud connectors.** Replace the generic HTTP relay calls for OpenAI /
  Anthropic / Gemini with their **official SDKs** (direct imports) — evaluate `openai`,
  `@anthropic-ai/sdk`, `@google/generative-ai`.
- **[12] npm library release.** Prepare the app/component for npm publication (DEP-4).

### G. Code quality & open-source readiness
- **[9] Code cleanup & organization.**
- **[10] Comment every source file** to prepare for an open-source release.

---

## 7. Work log

### 2026-07-10 — Phase 1B (MUI → shadcn/ui + Tailwind) + live QA
Migration shipped as draft **PR #2** (`worktree-phase-1b-shadcn`, commit `1aef3fe`); MUI/Emotion
retired for shadcn/ui + Tailwind across 32 files, SurveyJS re-bridged, 232 tests green.
**Live QA** against a Docker build of that branch (`localhost:3030`): DOM confirmed MUI-free;
auditor flow (landing, chat, questionnaire-as-shadcn-table, highlight) at parity. Findings in
the Phase 1B QA hand-off (folded into this entry in C6): B1 stray indigo chat top-bar and
B4 preview audit view not rendering, both fixed; B3 timer, verified working; B2 tutorial
rework, deferred to ROADMAP Phase 6. Investigator-side + SurveyJS-render check pending sign-in. (Note: the demo questionnaire
is the in-house shadcn Table, not SurveyJS — expected; SurveyJS renders for schema-configured
studies.)

### 2026-07-03 → 2026-07-09 — audit fixes + MVP build (branch `audit-fixes`)
Committed the whole working tree (junk cleanup → CRA→Vite migration → audit fixes P0–P2 →
hygiene). **P3** (relay honors `relay.decoding` + applies the study system/seed prompt),
**consent gate + auditor sessions**, **dashboard + tidy CSV/JSON export**. Unit suite grew
to 211 green.

### 2026-07-10 — UI, hardening, Supabase live verification
Live Docker QA of the full flow (fixed a questionnaire-export bug found during QA).
**Streaming chat (SSE)** for Ollama + OpenAI-compatible. **Visual pass** (teal accent,
dark/light, chat redesign, SurveyJS themed). **Relay hardening** (per-session request
ceiling MOD-7, fail-closed CORS). **Supabase `0001`–`0004` applied + verified live**,
including cross-investigator RLS isolation and append-only events via an anonymous auditor.
Suite at 220.

### 2026-07-10 — Model connectors
- **Public connector gating:** provider list gated on `availableProviders()` /
  `REACT_APP_COMMERCIAL_CONNECTORS`. Public build offers only **Ollama + WebLLM**, with an
  in-UI note that commercial providers are supported only via a self-hosted deployment
  (keys stay server-side). Flag wired through the self-host Dockerfile / compose / `.env`.
- **WebLLM added as a provider** (`schema.js`, no key / no base URL) with a `backend:'webllm'`
  branch in `modelToRelay` (never routed to the relay).
- **Ollama connector — commercial-grade UX** (`OllamaConnectorPanel`): live connection
  status, installed-model picker with metadata (size / params / quantization), and an in-app
  **model-pull** flow with streaming progress. New relay endpoints `POST /api/ollama/models`
  and SSE `POST /api/ollama/pull`.
- **WebLLM connector — built from scratch** on `@mlc-ai/web-llm` (lazy-loaded, code-split
  into its own chunk): `webllmEngine` (WebGPU probe, full 160+ model catalog, load w/
  progress, streaming chat) + investigator panel (WebGPU check, catalog picker, download &
  test) + auditor runtime (`APIClient` intercepts `backend:'webllm'`, runs in-browser,
  surfaces load progress via `onStatus`). Removed the stale legacy `src/utils/WebLLMClient.js`.
- Tests: connector gating, webllm schema/wire mapping, WebLLM engine helpers. Suite at **231**.

### 2026-07-10 — Phase 1B: UI foundation swap (MUI → shadcn/ui + Tailwind) `[D1]`
- **Tailwind + shadcn set up:** Tailwind v3 + PostCSS + `tailwindcss-animate`; teal light/dark
  palette moved into CSS-variable tokens (`src/index.css`) driving `tailwind.config.js`; `cn()`
  helper (`clsx` + `tailwind-merge`).
- **Primitive library** (`src/components/ui/*`): button, input, textarea, label, card, dialog,
  alert, badge, separator, tabs, tooltip, checkbox, switch, select, radio-group, toggle-group,
  avatar, progress, spinner, table, accordion (Radix-based), plus compat layout primitives
  (Box/Stack/Grid/Typography/List/Divider) and a lucide-react icon shim under the old MUI names.
- **theme.js** rewritten to a Tailwind dark-class provider (toggles `.dark` on `<html>`,
  persists `themeMode`); `ThemeModeProvider`/`useColorMode` API unchanged. `CssBaseline` retired.
- **SurveyJS re-bridged:** `--sjs-*` variables now point at the new CSS-variable tokens (no MUI
  `useTheme`/`alpha`), so the questionnaire follows light/dark automatically.
- **All 32 `@mui` files migrated** (App.jsx, feature0/, components/, layouts/) to the new
  primitives; every `sx` prop converted to Tailwind `className` (or plain `style` for dynamic
  values); `<Grid>` → Tailwind 12-col grid. **`@mui/*` + `@emotion/*` removed** from
  `package.json` — build verified clean with them deleted from `node_modules`.
- Added a `ui.smoke.test.jsx` render check for the primitive library. Suite at **232**,
  `vite build` clean, `node --check server/server.js` OK. Visual/behavioral parity to be
  confirmed live in the browser (Phase 1B exit criterion).

---

## 8. How to verify / run

- **Tests:** `npm test` (app, relay and migrations). **Lint:** `npm run lint`. **Build:**
  `npm run build` (app) and `npm run build:lib` (npm package).
- **Local dev:** `npm run relay` + `npm run dev` (see README "Develop").
- **Deploy:** one image, configured at start-up: `docker compose --profile local|supabase up
  -d --build`. Guides: `docs/deploy-local.md`, `docs/deploy-supabase.md` (which holds the one
  migration list).

---

## 9. Technical decisions (2026-07-10)

Short decision records for cross-cutting choices. See `ROADMAP.md` for where each lands.

### D1 — UI library: migrate off MUI to shadcn/ui + Tailwind (revised 2026-07-10)
**Decision:** Replace **MUI** with **shadcn/ui (Radix primitives + Tailwind CSS)**. MUI reads
as "boxed"/Material-y; shadcn gives a more modern, distinctive look and full design control
(components are copied into the repo — we own them). Supersedes the earlier keep-MUI call.
**Cost accepted:** the biggest single migration in the plan — a paradigm shift from MUI
`sx`/`styled` to Tailwind utilities across ~47 JSX files, plus assembling complex components
piecemeal (e.g. TanStack Table, react-day-picker). SurveyJS theming is preserved: it themes
off `--sjs-*` CSS variables independent of the component library, so we re-point those vars at
the new design tokens rather than redoing it.
**Sequencing:** done **early** as its own **ROADMAP Phase 1B**, before the UI-heavy phases
(2/4/6), so new screens aren't built on MUI and migrated twice.
**Publish note (Phase 8):** shipping shadcn components in the npm library (`DEP-4`) requires
shipping compiled CSS or requiring consumer Tailwind config — handle in packaging.

### D2 — Language: adopt TypeScript incrementally
**Decision:** Adopt **TypeScript**, incrementally (not a big-bang rewrite). Current code is
~15.3k LOC across 120 `.js`/`.jsx` files with no tsconfig, and has many data shapes crossing
boundaries (event-sourced `chat_events`, seam/factory layers, `deriveRuntimeConfig`,
provider→relay wire mapping, export projection) — exactly where types pay off.
**Approach:** enable `allowJs` + add a tsconfig; type the **seams/contracts first** (schema,
runtime config, relay helpers, export), then convert file-by-file. Vite + Vitest run TS with
near-zero config.
**Why now:** the Phase 1 account rework changes core data shapes (type them as you touch
them), and the planned npm release (`DEP-4`) is expected to ship `.d.ts` types. Tracked across
**ROADMAP Phase 1** (seams) and **Phase 8** (finish + emit types).

### D3 — Phase 1 account & profiles model (locked 2026-07-10)
Building on the existing **per-study role** model (`study_members` + `studies.owner_id`),
which already lets one account be investigator on one study and auditor on another:
1. **Explicit investigator flag** — add `profiles.can_investigate boolean` (not derived).
2. **Self-serve** — set `can_investigate = true` when a user creates their first study;
   everyone always has auditor mode.
3. **Dedicated `study_assignments` table** — supports **pending-by-email** invitations that
   resolve to a `user_id` on signup/login (not folded into `study_members`).
4. **Email-only assignment for now** — no `username` column yet.
5. **Assignment grants gated access** — a named assignee enters without an access code but
   still requires study `status='open'`; anonymous access-code join stays for bulk recruitment.
Full work breakdown + RLS/`redeem_assignment` details in `ROADMAP.md` Phase 1.

### D4 — Mode switch & dashboards (locked 2026-07-10)
- **Top-bar mode toggle** for the auditor/investigator switch, shown **only** to accounts with
  `can_investigate`; auditor-only accounts never see it (no account switch, no re-login).
- **Dashboards follow the active mode:** investigator mode shows *my created studies* by
  lifecycle (Draft / Open / Closed); auditor mode shows *Assigned / In progress / Completed*.
Details in `ROADMAP.md` Phases 1 (toggle) and 2 (dashboards).

---

## 10. Maintenance & aging risks

Nothing is hard-time-bombed, but these age and need a standing cadence. A recurring quarterly
maintenance task automates the checks below.

- **WebLLM model catalog.** `src/tools/webllm/webllmEngine.js` reads
  `prebuiltAppConfig.model_list` from `@mlc-ai/web-llm@^0.2.84`; that catalog and its model IDs
  (e.g. `Llama-3.2-3B-Instruct-q4f16_1-MLC`) rotate across web-llm releases. Bump the dep and
  re-verify the catalog periodically.
- **Hardcoded cloud model IDs.** `StudyConfigForm.jsx` placeholders `gpt-4o`,
  `claude-3-5-sonnet-latest`, `gemini-1.5-pro` will age as providers retire model IDs
  (`-latest` self-heals; the others don't). The Phase 5 SDK migration (`[11]`) should fetch
  live model lists instead of hardcoding.
- **Provider API contracts.** The generic-HTTP relay can break when OpenAI/Anthropic/Gemini
  change response shapes; the official-SDK move (`[11]`, Phase 5) mitigates this.
- **Dependency security drift.** Current instance: axios SSRF/prototype-pollution (high) +
  DOMPurify XSS advisories (see §5.3). Recurs — run `npm audit` on a cadence.
- **UI stack (post-migration).** After D1's move to shadcn/ui + Tailwind, track Tailwind and
  Radix major bumps (breaking utility/API changes) instead of MUI versions. Until Phase 1B
  lands, MUI is still present.
- **Framework drift.** React 19.0, Vite 5, Vitest 2 are each a major behind latest. Not
  urgent; accumulates.
- **No Node `engines` pin.** Builds could break silently on a future Node major — pin
  `engines.node` in `package.json` (cheap insurance).
- **Committed self-host secrets.** `JWT_SECRET`/anon key rotation is a rotate-now, not an
  expiry (see §5.1).

---

## 11. Architecture cleanup plan (2026-11-16)

Written after a full audit of `main` @ `cf05754` (2026-11-16).

**Problem.** The app grew as separate pieces stitched together. Each area has two or three
versions of the same thing, built at different times, so settings, setup and the
investigator/auditor views overlap. This section is the plan to collapse each area to one
version. The phases are numbered **C0–C6** to keep them distinct from the `ROADMAP.md` phases;
the mapping is at the end.

### D5 — Cleanup scope (locked 2026-11-16)
1. **Remove the old standalone app** (`REACT_APP_FEATURE0` off: in-app survey builder, fixed
   Likert audit, hardcoded `user123`). One app: the study platform.
2. **Keep both storage options as real options**: local (browser, single machine; investigator
   and auditors share one browser, e.g. a lab kiosk) and Supabase (multi-user). Chosen by
   **one** setting, not four flags.
3. **Keep** the public demo, investigator preview, view-only replay and the embeddable npm
   package. (Supersedes `ROADMAP.md` Phase 0's "delete empty `src/lib.js`": `lib.js` becomes
   the library entry in C6.)
4. **Security fixes are folded into the restructure** and land first, as C1. Until C1 ships,
   do not deploy publicly with provider API keys set.

### Today vs. after cleanup

| Area | Today | After cleanup |
|---|---|---|
| App shell | `App.jsx` (own state machine) wrapped by `Feature0Shell` (demo/preview/study flags); pages/layouts import back from `App` (circular) | One shell with named screens: Gate, Investigator, Auditor, Demo, Preview, Replay |
| Settings | `index.js` `appProps.config`, global `AppConfig`, `timerConfig.js`, `principles.js`, `SurveyConfiguration.js` + `surveyQuestions.json`, `studyConfig/schema.js`, 12 `REACT_APP_*` flags, relay env | Three layers: deployment, study, relay (below) |
| Storage | 4 flags (`AUTH`/`STUDIES`/`SESSIONS`/`PERSISTENCE`) that can be mixed; module singletons; study id set by mutating `store.studyId` | One `Backend` (local or Supabase) chosen once, passed via context |
| Model setup | `OllamaConnectorPanel` + `WebLLMConnectorPanel` (used); `APIKeySetup`, `LLMSelector`, `OllamaSetup`, `WebLLMSetup`, `BackendStatus` (dead); 7 overlapping relay endpoints | Relay model catalog + one model picker |
| Study setup | `StudySetup` wizard + `StudyConfigForm` + `QuestionnaireAuthor`; legacy `SurveyMaker` | One study editor with sections |
| Audit | `AuditFlow` (new) + `AuditForm` (legacy) + 3 legacy states + 4 tutorials | `AuditFlow` only; states chat → audit → complete |
| Transcripts | `ChatHistory`, `ConversationHistory`, `ChatMessages` | One transcript component |
| Deploy | `dockerfile` + `self-host/Dockerfile`, 2 compose files, `nginx.conf`, `render.env` | One image, configured at start-up |
| Docs | 7 Markdown files that disagree (e.g. migration lists) | README + `docs/` + PLAN.md |

### Target shape
- **Deployment config (`LayAuditConfig`)**, one runtime object: backend (`local` | `supabase`),
  Supabase URL/key, relay URL, enabled connectors, debug. The Docker build reads it from the
  relay at start-up; the npm package takes it as props. (Build-time `REACT_APP_*` flags can't
  work for a published package.)
- **Study config**, the only source for anything per study: model (catalog id), system prompt,
  decoding, timers, principles, sidebar message, questionnaire, consent, reactions, completion
  code or redirect.
- **Relay config** (server env only): model catalog, provider keys, allowed Ollama hosts, CORS,
  limits. Studies refer to a catalog entry by id; the browser never sends a provider URL or key.

### Phases (each ends with tests + build green and is shippable)

**C0 — Safety net and dead code.**
- CI on Node 22 with `npm audit` and lint; pin `engines.node`.
- Smoke tests for the full flow (create study → join → chat → audit → export) in both backends.
- Delete unused code: `APIKeySetup`, `LLMSelector`, `OllamaSetup`, `WebLLMSetup`,
  `BackendStatus`, `FinalAssessment`, `AuditInstructions`, `src/tools/llm/`, `nginx.conf`, the
  tracked `build/` folder.
- *Done when:* CI green, no user-visible change.

**C1 — Relay rebuild (security fixes land here).**
- Model catalog + `/api/models` replace `/api/test-api-key`, `/api/test-model`,
  `/api/list-models`, `/api/ollama/models`, `/api/ollama/api/tags`, `/api/webllm/models`,
  `/api/set-config`.
- No `baseUrl` or key from the client. Fix the slow-upstream crash (`headersSent` guard + abort
  upstream). Block private addresses properly (resolve DNS, no redirects). Restrict Ollama pulls
  to investigators.
- Safe defaults when `NODE_ENV` is unset; security headers + CSP; correct `trust proxy`.
- Supabase mode: relay verifies the user's JWT and rate-limits per user.
- Sanitize chat Markdown (`rehype-sanitize`, allow only `trails-audit-mark`) and questionnaire
  HTML (DOMPurify).
- *Done when:* none of the audit's relay or XSS repros work.
- *As built (2026-11-16):* **D6 — server allowlist** chosen over typed addresses: Ollama/vLLM
  servers come from `OLLAMA_URLS` / `VLLM_URLS` (no DNS checks needed, since no request
  address is ever called). Relay split into `server/{config,app,providers,auth,security}.js`;
  `server/__tests__/relaySecurity.test.js` replays each audit attack. The seven endpoints were
  cut to five plus `/api/relay-config` (the two unused, vulnerable ones removed); merging the
  remaining setup endpoints into one `/api/models` moves to **C4**, with the editor merge.

**C2 — Remove the old standalone app.**
- Delete `AuditForm`, `SurveyMaker`, `SurveyConfiguration.js`, `surveyQuestions.json`, legacy
  `AUDIT_*` states, the `REACT_APP_FEATURE0` switch, `user123`, the bundled sample export.
- Move principles + sidebar message into study config; port the tutorials still needed to
  `AuditFlow`.
- *Done when:* one entry path; `App.jsx` is an `AuditSession` component.
- *As built (2026-11-16):* conversation states are `chat → audit → complete`; the old
  `audit_*` sub-states still load (`isAuditState`), and only END_CHAT advances a conversation
  (a late reply no longer skips audit steps). Studies saved with the old builder's
  `surveyQuestions` are converted to SurveyJS on load (`audit/legacySurvey.js`). The demo runs a
  built-in study config (`studyConfig/demo.js`). Principles + sidebar note are
  `config.guidance`, editable in the study editor. App initializes once per session (the
  re-run that could overwrite audit answers is gone); errors and the API-error dialog (now
  showing the relay's reason) render on every screen. `App.jsx` kept its name for now (lib.js
  exports it); the rename is part of C6 packaging. Kept for C5: view-only replay's destructive
  import.

**C3 — One config, one backend.**
- Add `LayAuditConfig` + a `Backend` context; remove `AppConfig`, module singletons,
  `REACT_APP_STUDY_ID`, and the `store.studyId` mutation.
- Every conversation carries its own `studyId`, `sessionId`, `userId` (fixes cross-study mixing
  in local exports and the Supabase insert with a null `study_id`).
- Type these seams first (D2).
- *Done when:* the only `REACT_APP_*` flags left are the ones that seed `LayAuditConfig`.
- *As built (2026-11-16):* `src/config/layauditConfig.js` (one `REACT_APP_BACKEND=local|supabase`
  switch; the four old flags still work, with a warning), `src/backend/` (`createBackend` →
  `{ auth, studies, sessions, conversations, relay }`, all local or all Supabase on one client;
  `LayAuditProvider` / `useBackend` / `useLayAuditConfig` / `useRelayConfig`), and
  `src/session/SessionContext.jsx` (App builds one `ConversationHandler` + API client per audit
  session). Deleted: `AppConfig`, `db.js`, `supabaseClient.js`, every `get*()` singleton,
  `setPersistenceOverride`, `REACT_APP_STUDY_ID`, the `store.studyId` mutation, and axios in
  the frontend. Stores take a scope (`createConversation(scope)`, `listConversations(scope)`);
  IndexedDB schema v2 indexes `studyId`/`sessionId` and keeps older records, which the data
  page offers separately as "not linked to a study". The demo uses its own IndexedDB
  (`trailsDemo`). Auditor sessions are opened before the audit session mounts, so new
  conversations carry the session id. **D2 note:** the seams are typed with JSDoc
  (`ConversationScope`, `ConversationStore`, `Backend`, `LayAuditConfig`, `RelayClient`) rather
  than TypeScript; TypeScript adoption stays with ROADMAP Phase 8 / C6.

**C4 — One shell, one study editor, shared views.**
- A small router replaces the flag juggling; the D4 mode toggle lives in this shell.
- Merge `StudySetup`, `StudyConfigForm`, `QuestionnaireAuthor` and the connector panels into one
  study editor: Details, Model, Conversation, Questionnaire, Consent & completion, Share.
- One transcript component; errors shown on every screen; a completion code or redirect at the
  end (nothing listens for `trails-chatbot:audit-finished` today).
- The between-conversation dialogs are modal and can't be dismissed, which also blocks the Exit
  button behind them (seen in the C2 browser check).
- *Done when:* each role has one predictable path.
- *As built (2026-11-18):* `src/router` (History API; memory mode for tests) drives
  `Feature0Shell`: `/` (dashboard or sign-in), `/join[?code=]` (old `/?code=` links redirect
  there), `/demo`, `/study/:id` (an auditor's session; a refresh resumes it),
  `/studies/:id/:section` (editor), `/studies/:id/data`, `/studies/:id/preview`. Deep links
  survive sign-in. `editor/StudyEditor.jsx` + `StudyConfigSections.jsx` replace `StudySetup` /
  `StudyConfigForm`: one draft, one Save, a warning before unsaved changes are lost, and issues
  listed per section in the form's words. With the relay's settings it also flags a model server
  the relay doesn't allow or a provider without an API key; any issue blocks opening the study.
  `QuestionnaireAuthor` is the Audit section (no Save of its own). One `POST /api/models`
  replaces `/api/list-models`, `/api/test-model` and `/api/ollama/models`. Study config gains
  `completion { code, redirectUrl }` (http(s) only): the end screen shows the code and a return
  link, calls `onSessionComplete` and fires `trails-chatbot:audit-finished`. End and
  between-conversation dialogs became inline cards, so Exit always works. `ChatHistory` is the one
  transcript (audit steps and end screen); it is read-only, and reactions are refused once a chat
  has ended. The data page leaves out the investigator's own preview runs unless ticked. The demo
  uses one of the relay's allowed Ollama servers. SurveyJS loads its fontless CSS (no Google
  Fonts). Deleted: `StudySetup`, `StudyConfigForm`, `ChatDialog`, `ExportManager`,
  `CompleteLayout`. **D4 mode toggle deferred** to ROADMAP Phase 1: it needs the D3 profile
  (`can_investigate`) first.

**C5 — Data integrity.**
- Migration `0006`: auditors can only add to their own data and only while the chat is open;
  conversations lock once complete; `append_chat_event` checks ownership, not just membership.
- Save audit answers and the complete state in one write; cancel a streaming reply when the chat
  ends; timers use stored deadlines, not tick counts (after a reload the sidebar reads "no time"
  and its progress bar gets `NaN`; the overall bar also shows the per-chat percentage).
- Exports: message rows + a per-conversation row, CSV formula escaping, a study-config hash as the
  version (today `configVersion` is always 1).
- View-only replay runs on a separate in-memory store and never deletes real data.
- *As built (2026-11-18):* `0006_data_integrity.sql` splits the conversation policies (read and
  add your own; update only your own open chat, and only chat → audit; no delete), limits
  `append_chat_event` to the owner while the chat is open, adds `complete_conversation` (audit
  answers + complete state + end time in one write; a retry is a no-op) and `config_hash` columns,
  lets auditors change only `consent` / `launch_metadata` on their own in-progress session, and
  makes reactions insert-only. `supabase/__tests__/migrations.test.js` runs every migration in
  PGlite with an `auth.uid()` shim and checks these rules. Every store (`IndexedDBStore`,
  `SupabaseStore` and the new `MemoryStore`) follows the same rules (`conversationRules`,
  `ConversationClosedError`) and none has a delete. `ConversationHandler.completeAudit` replaces
  the three writes; `AuditFlow` shows a "Try again" banner if it fails. Ending the chat stops a
  reply still streaming (an `AbortController` reaches the relay and WebLLM); what arrived is saved
  with `interrupted: true` and shows a "Cut off when the chat ended" badge. `ChatTimerSystem`
  stores time used plus when the clock last started, so a reload keeps the deadline (checked in
  the browser: a chat expires at its original time after a reload). The sidebar shows whichever
  limit binds, and the bar is never `NaN`. The clock is saved per session
  (`chatTimerState:<study>:<session>:<user>`). One App effect decides when it runs (chat state,
  no tutorial or dialog open), which also fixes a clock frozen through the first chat. The
  time-up dialog's End button works mid-reply. The sidebar End button still waits for the reply.
  Exports gain a `conversation` row and message/event rows (flags: edit, edited, interrupted,
  fixed first turn; restart, end, API error), OWASP-style formula escaping in CSV (undone on
  import), and `config_hash` (`studyConfigHash`: sorted-key JSON → cyrb53) on sessions,
  conversations and every row. The data page counts only audit observations. View-only replay
  loads into `createReplayStore` (in memory); the old code that deleted and re-imported real
  conversations is gone. *Follow-ups:* a refresh resumes a session only for anonymous auditors,
  so someone who joins with a code while signed in starts over (unchanged since C4).
  `ChatBox`'s tutorial effect leaves its callbacks out of its dependencies (lint warning; harmless
  while App passes stable ones).

**C6 — Packaging and docs.**
- One Dockerfile + one compose file with `local` and `supabase` profiles; config supplied at
  start-up.
- A real library build for the npm package (`LayAuditConfig` as props; ship compiled CSS per D1).
- Fold the docs into README, `docs/deploy-local.md`, `docs/deploy-supabase.md` and PLAN.md, with
  one correct migration list (today `supabase/SETUP.md` lists only 0001–0002 and `README.md`
  0001–0003).
- *As built (2026-12-11):* The relay serves `GET /trails-config.json` (`backend`, `supabase`
  URL and anon key, `commercialConnectors` when set; never a provider key), built from
  `TRAILS_BACKEND`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_PUBLIC_URL` (the browsers'
  address when the relay reaches Supabase by another one). The app fetches it before rendering
  (`src/config/runtimeConfig.js`); its values override the build's `REACT_APP_*`, which now only
  matter for dev builds and static hosts. Invalid settings show a "LayAudit isn't configured
  correctly" page that says where to fix them. Empty settings count as unset (Compose passes
  unset ones as `""`). One `Dockerfile` (no build-time settings; runs as `node`, health check
  on `/api/health`) and one `docker-compose.yml` with `local` and `supabase` profiles and an
  explicit list of passed-through settings (no `env_file`, so dev `REACT_APP_*` values never
  reach a container); `self-host/` and `render.env` are gone. Checked: the image built and ran
  with each backend; the `local` profile came up healthy and chatted with a stand-in model on
  the host. `LayAuditApp` (`src/LayAuditApp.jsx`) is the whole app: `config`, `routing`,
  `basePath`, `initialPath`, `onSessionComplete`; the router gained `basePath` and `useHref`
  (the study editor's join link uses it). `npm run build:lib` (`vite.lib.config.js`) builds
  `dist/layaudit.js` (ESM, dependencies external, React a peer) and `dist/layaudit.css` (Tailwind
  + SurveyJS styles), with hand-written types in `types/layaudit.d.ts`; `npm pack` ships 7 files.
  Checked in a scratch Vite + TypeScript project and in a host page that embeds LayAudit under
  `/trails` and chats through a relay on another origin. `App.jsx` is now `AuditSession.jsx`.
  `npm run relay` runs the relay in development mode on :3001 and `npm run dev` forwards `/api`
  and `/chat` to it. `date-fns` (unused) is gone. Docs: README (run, develop, configuration
  layers, embedding), `docs/deploy-local.md`, `docs/deploy-supabase.md` (the one migration list,
  0001–0006, and the Render settings); `README(for_reviewers).md`, `supabase/README.md`,
  `supabase/SETUP.md` and `PHASE-1B-QA-FINDINGS.md` are folded in and removed.
  CI also builds the package and builds and starts the image.
  *Follow-ups:* the 3 `npm audit` advisories open since C5 (cross-spawn, dompurify, ws) were
  fixed in the next commit by updating just those packages; dompurify's floor is now ^3.5.1
  (LayAudit never used the affected `SAFE_FOR_TEMPLATES` option). Found while trying the
  build (both already on `main`): a highlight dragged from one bullet into the next landed in
  the wrong place and was saved with text that didn't match it (the selection direction was
  guessed by comparing offsets in two different text nodes, and the mark was injected into
  the Markdown, which can't span blocks). Highlights are now drawn and read through
  `tools/audit/sourceMarks.js` (each rendered text run knows its message offset; marks are
  drawn per block), with tests in `ChatMessages/highlighting.test.jsx`. The End Conversation
  buttons now wrap their label. Also found while trying it, and caused by C4: once a chat
  ended, the reaction buttons were hidden and nothing showed what the auditor had chosen
  (the reactions were still saved and exported). After the chat, each chatbot reply now
  shows the reactions read-only (`ReactionSummary` in `ChatMessages.jsx`), and the end
  screen's summary counts them. Run without Docker, the relay's default Ollama list starts
  with `host.docker.internal`, which new studies default to and which doesn't resolve on a
  plain Mac; set `OLLAMA_URLS=http://localhost:11434` there (follow-up: a better default).
  Found after the first deploy (Render, Supabase, `OLLAMA_URLS=none`): the public demo
  couldn't chat. It used the default Ollama model through the relay, but the relay had no
  Ollama server, and in a Supabase deployment `/chat` needs a sign-in the demo never has.
  The demo now uses an Ollama server only when the visitor can see one (local deployments,
  or a signed-in investigator); otherwise it runs `Llama-3.2-1B-Instruct-q4f16_1-MLC` in the
  browser with WebLLM, which never calls the relay, and says up front when the browser has
  no WebGPU. Tests in `feature0/__tests__/demoSession.test.jsx`. Follow-up: when a GPU
  server is added to `OLLAMA_URLS`, Supabase visitors still get the in-browser model; giving
  them the server needs an anonymous sign-in for the demo and a way to pass the server
  without listing it publicly.
  Also: the demo kept its conversation and timer in the browser, so someone coming back
  after leaving a demo partway through landed on "You have reached the time limit" with the
  old chat. Each visit now starts fresh (`startDemoVisit` in `Feature0Shell.jsx` clears the
  `trailsDemo` database and the demo's timer); a refresh in the same tab keeps the
  conversation, and "Exit demo" ends the visit.
  Since 2026-12-25 `/demo` opens on a guided example (`src/demo/`): one prepared conversation,
  highlights, two questions and the exported data, with no model or download. The live chat moved
  to `/demo/live` as an optional second step, on computers that can run it.
  Since 2026-12-25 highlights can have a problem category (EVAL-4), saved in their `label` field.
  Investigators edit the list under Audit steps; studies saved before this have none, so their
  screens and config hash don't change. `/studies/:id/findings` (DASH-6, `src/feature0/findings/`,
  logic in `src/tools/findings/`) counts people per category. It compares participants word by
  word only on a fixed opening message, the one text they all saw. Words
  selected by touch get a "Highlight the selected words" button, as in the guided demo
  (`ChatMessages/useTouchSelection.js`, used by both).
  Before publishing the
  package: pick its name, drop `"private": true`, set the version. Its stylesheet includes
  Tailwind's preflight, which resets the host page too. TypeScript beyond the package's types
  stays ROADMAP Phase 8. The signed-in-auditor resume gap from C5 remains.

### Mapping to `ROADMAP.md`

| Cleanup phase | ROADMAP phase(s) it covers or prepares |
|---|---|
| C0 | Phase 0 (legacy cleanup, `npm audit`) |
| C1 | Phase 0 security checklist; Phase 3 (server enforcement); Phase 5 (official SDKs plug into the catalog) |
| C2 | Phase 0 (retire `AuditForm`/`SurveyMaker`) |
| C3 | Prerequisite for Phase 1 (the account/profile model builds on the `Backend` layer) |
| C4 | Phase 2 (dashboards); Phase 4 (setup rework, principles, sidebar message); D4 toggle moved to Phase 1 |
| C5 | Phase 3 (resume, interrupted streaming); Phase 4 (highlighting fixes); timer bug `[15]` |
| C6 | Phase 8 (npm release, docs, code organization) |
