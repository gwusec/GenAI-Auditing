# TRAILS Chatbot-Audit Tool — Phased Roadmap to V1

**Created:** 2026-07-10 · **Status updated:** 2026-12-11 · **Companion to:** `PLAN.md` (single source of truth)

This roadmap sequences the remaining work from `PLAN.md` §5 (prioritized remaining work) and
§6 (2026-07-10 enhancement backlog) into **nine executable phases**. Requirement IDs in
brackets (e.g. `AUD-8`, `[17]`) refer back to the catalogs in `PLAN.md` §3 and §6 — this file
carries no requirements of its own, only sequencing and scope.

**Sequencing principle — architecture-first.** The biggest structural change (`§6.A`: making
*auditor* and *investigator* two profiles of one account, plus study assignment) touches the
data model, RLS, auth, and every landing screen. It is scheduled **early (Phase 1)** so that
later feature and UX work is built on the final account model rather than reworked onto it.
Deploy-blocking security items and pre-rework cleanup are pulled into **Phase 0** so the
foundation is green and clean before the rework lands.

**Status (2026-12-11).** Each work item is tagged **[Done]**, **[Partly]**, **[Not started]** or
**[Not rechecked]**. The tags come from a check of the code on `main` after the architecture
cleanup (`PLAN.md` §11) and the fixes that followed it; items marked [Not rechecked] were
not looked at again. A tag says whether the code exists, not that every exit criterion has
been re-verified live.

**Effort key:** `S` ≈ 1–3 days · `M` ≈ 1–1.5 weeks · `L` ≈ 2–2.5 weeks (solo / small team).
Estimates are planning-grade, not commitments.

**Cross-cutting technical decisions** (recorded in `PLAN.md` §9–§10):
- **Migrate MUI → shadcn/ui + Tailwind** — done early as **Phase 1B**, before the UI-heavy phases. `[D1]`
- **Adopt TypeScript incrementally** — type the seams/contracts in Phase 1, finish + emit `.d.ts` in Phase 8. `[D2]`
- **Top-bar mode toggle + mode-driven dashboards** — Phases 1 & 2. `[D4]`
- **Standing maintenance cadence** — WebLLM catalog + cloud model IDs + `npm audit` + framework drift age over time (`PLAN §10`); a recurring maintenance task covers this.

---

## Milestones at a glance

| Milestone | Reached after | Meaning |
|-----------|---------------|---------|
| **Single-machine MVP** | Phase 0 | Secure, green, deployable where investigator + auditor share a host. |
| **Public multi-user MVP** | Phase 3 | Account model, role dashboards, and server-side enforcement in place; safe to expose. |
| **V1** | Phase 8 | Highlighting/setup rework, remote auditors, official SDK connectors, full UX sweep, Arena, and npm packaging complete. |

## Phase overview

| Phase | Theme | Effort | Depends on | Status (2026-12-11) |
|-------|-------|--------|-----------|--------|
| 0 | Foundation hardening & cleanup | M | — | Done, except two small UI bugs not rechecked |
| 1 | Account & profiles architecture | L | 0 | Not started (anonymous-to-account upgrade exists in the auth code only) |
| 1B | UI foundation swap (shadcn/ui + Tailwind) | L | 0 | Done |
| 2 | Role landing screens & dashboards | M | 1, 1B | Not started |
| 3 | Server-side enforcement & resilience | M | 1 | Partly (interrupted streaming done) |
| 4 | Audit/highlighting fixes & setup rework | L | 1, 1B | Partly (highlighting [17]–[19], principles and sidebar message done) |
| 5 | Remote auditors & robust connectors | M | 1 | Partly (WebLLM runs in the auditor's browser; vLLM supported) |
| 6 | UX sweep, responsive & a11y | M | 2, 4 | Partly (local mode is study-scoped) |
| 7 | Arena (two-model comparison) | L | 3, 1B | Not started |
| 8 | Packaging & open-source readiness | M | all | Partly (package builds; Node pinned; relay tests) |

**Phase 1B is a hard gate for UI work.** It only depends on Phase 0, so it can run in parallel
with Phase 1's data/auth work — but every phase that builds or reworks screens (2, 4, 6, 7)
depends on it, so the component library is switched *before* new UI is built, not after.
Phase 3 (server-side) and Phase 5 (connectors) are largely UI-independent and need not wait.

---

## Phase 0 — Foundation hardening & cleanup
**Effort: M · Blocking for any deploy · No dependencies**

**Goal.** A secure, green, deployable baseline with dead code removed — so the Phase 1 rework
starts from a clean, trustworthy foundation.

**Work items**
- **[Done]** Rotate the committed self-host `JWT_SECRET` / anon key; one-time scrub of any stored provider keys. `[PLAN §5.1, SEC]` The self-host files were removed from the repository (they remain in old history), so anyone still running that old self-hosted setup should change its secret.
- **[Done]** Set `ALLOWED_ORIGINS` and review rate limits for the deploy target. `[PLAN §5.2]` Same-origin by default since the relay rebuild (C1).
- **[Done]** Triage `npm audit` — confirmed live: high-severity **Axios SSRF/prototype-pollution** and multiple **DOMPurify XSS** advisories; resolve or document the criticals/highs. `[PLAN §5.3]` `npm audit` reports no high or critical advisories.
- **[Done]** Enable Supabase Auth toggles: disable email confirmation + enable anonymous sign-ins. `[PLAN §5.4]` Confirmed on the live project on 2026-12-11.
- **[Done]** Legacy cleanup: retire `AuditForm` + `SurveyMaker`, delete the dead `src/tools/llm/` stub and empty `src/lib.js`, retire the static `/api/webllm/models` endpoint. `[PLAN §5.8]` `src/lib.js` is now the npm package's entry.
- **[Partly]** Non-architectural bug fixes: timer not firing `[15/AUD-4]`, reactions rendering on the audit transcript, two-click PREVIEW, dashboard "Create & set up" button clip. Timer and reactions fixed; the PREVIEW double-click and the button clip were not rechecked.

**Exit criteria**
- Public-deploy security checklist green (secrets rotated, CORS locked, criticals/highs triaged, Supabase toggles set).
- No legacy/dead code paths remain; suite still green (`npx vitest run`), `vite build` clean, `node --check` OK.
- Core single-machine auditor loop runs without the known runtime bugs.

---

## Phase 1 — Account & profiles architecture
**Effort: L · Depends on Phase 0 · The keystone phase**

**Goal.** Replace the two-account-types model with **one account that can hold two profiles**
(auditor + investigator), and add study assignment. This is the data-model change everything
else is built on.

**Key reframe.** The current schema already carries most of this: roles are **per-study**
(`study_members.role` + `studies.owner_id`), so one account can already be investigator on
study A and auditor on study B; `profiles.is_anonymous` exists and `0002` already syncs a
profile when an anonymous user upgrades. So Phase 1 is mostly **frontend (mode switch +
routing) + one new assignment structure**, not a new account model.

**Design decisions (locked 2026-07-10)**
1. **Investigator capability = explicit flag.** Add `profiles.can_investigate boolean` (not
   derived). Cleaner routing; lets deployments gate study creation later.
2. **Self-serve.** A user becomes an investigator by creating their first study — set
   `can_investigate = true` at that point (app-level, or a trigger on `studies` insert).
   Everyone always has the auditor mode.
3. **Dedicated `study_assignments` table** (not folded into `study_members`), supporting
   **pending-by-email** invitations that resolve to a `user_id` when that person signs
   up/logs in.
4. **Email-only assignment for now.** No `username` column yet (defer to a later phase if
   needed). Match on email; `display_name` stays cosmetic.
5. **Assignment grants gated access.** A named assignee enters the study **without** an access
   code, but still subject to study `status = 'open'`. Anonymous access-code join stays for
   bulk recruitment — the two paths coexist. Membership (`study_members` auditor row) is
   created when the assignee accepts/starts.

**Work items**
- **[Not started]** **Profiles:** add `can_investigate` (decision 1); set it on first study creation (decision 2). `[6]`
- **[Not started]** **Mode switch, not account switch** `[2/6, D4]`: a **top-bar mode toggle** shown only to accounts with `can_investigate` (auditor-only accounts never see it) + role-aware routing. No re-login, no schema beyond decision 1. Build the toggle in the new component library (coordinate with Phase 1B).
- **[Partly]** **Real auditor accounts + anonymous upgrade** `[5/AUD-2]`: email/password registration; upgrade an anonymous auditor via Supabase's anonymous-account linking (same `auth.users.id`, so conversations/sessions carry over; `0002` sync trigger already covers profiles). Keep anonymous join. The auth provider can upgrade an anonymous auditor (`linkEmail`); no screen uses it yet.
- **[Not started]** **`study_assignments` table** `[7]` (decision 3): `study_id`, nullable `assignee_id` → profiles, `assignee_email`, `status` (assigned/accepted/completed/declined), `assigned_by`, timestamps; `unique(study_id, assignee_email)`. Resolve `assignee_id` on signup/login by matching email (extend the `0002` new-user/sync handlers, or a resolver in `0005`).
- **[Not started]** **`redeem_assignment` RPC** (SECURITY DEFINER, mirrors `redeem_access_code`): validates study is `open`, creates the `study_members` auditor row, marks the assignment accepted.
- **[Not started]** **Migration `0005`** (idempotent, applies after `0001`–`0004`) + **RLS**: investigators of a study manage its assignments (`is_study_investigator`); an assignee reads their own (`assignee_id = auth.uid()` or `assignee_email` = caller's profile email). `is_study_member`/`is_study_investigator` helpers unchanged. Note: `0005` and `0006` are now taken (session progress, data integrity); this needs the next number.
- **[Partly]** **TypeScript at the seams** `[D2]`: enable `allowJs` + add tsconfig; type the data contracts touched here (profiles, assignment, runtime config, `chat_events`). Start of incremental TS adoption. Hand-written types for the npm package (`types/trails.d.ts`); no tsconfig yet.

**Exit criteria**
- One signed-in account operates as both investigator and auditor via a mode switch (no re-login).
- An investigator assigns a study by email — including to someone with **no account yet** — and it appears on that auditor's dashboard once they sign up/in.
- An assigned auditor enters an `open` study without an access code; anonymous access-code join still works end-to-end.
- RLS isolation re-verified live (including the dual-role case from `PLAN §4.3 Users`); `study_assignments` rows are not visible cross-study.
- Migration `0005` applies cleanly in order after `0001`–`0004`.

---

## Phase 1B — UI foundation swap (shadcn/ui + Tailwind)
**Effort: L · Depends on Phase 0 · Hard gate for Phases 2/4/6/7 · `[D1]`**

**Goal.** Replace MUI with **shadcn/ui (Radix + Tailwind)** as the component foundation, so all
subsequent UI is built on the new stack — not on MUI and then migrated. Runs in parallel with
Phase 1's data/auth work.

**Work items**
- **[Done]** **Tailwind + shadcn setup:** install/configure Tailwind for the Vite build, initialize shadcn, define the design tokens (carry over the teal accent, light/dark).
- **[Done]** **Re-bridge SurveyJS:** re-point the `--sjs-*` CSS variables at the new design tokens (theming approach is preserved; only the source tokens change).
- **[Done]** **Component migration:** convert MUI usage across ~47 JSX files to shadcn/Radix + Tailwind — buttons, inputs, selects, cards, dialogs, and the ~12 legacy `<Grid>` sites (→ Tailwind layout). Pull in complex components as needed (e.g. TanStack Table for data views, react-day-picker for dates).
- **[Done]** **Retire MUI:** remove `@mui/*` and `@emotion/*` once no imports remain; update `theme.js` to the new token system.
- **[Done]** **Keep parity:** this is a like-for-like visual/behavioral migration — no new features; the full auditor + investigator flows must still work.

**Exit criteria**
- No `@mui/*` / `@emotion/*` imports remain; app builds and runs on shadcn/Tailwind.
- Teal light/dark theme preserved; SurveyJS renders themed via the re-bridged `--sjs-*` vars.
- Test suite green (`npx vitest run`) and `npx vite build` clean; the end-to-end flows work as before the swap (verify live in the browser).

---

## Phase 2 — Role landing screens & dashboards
**Effort: M · Depends on Phases 1 & 1B**

**Goal.** Give each profile its own home with correctly bucketed studies and basic personal
analytics.

**Work items**
- **[Not started]** **Mode-driven landing screens** `[6/DASH-1, D4]`: dashboards follow the active mode. **Investigator mode** — *my created studies* (`owner_id = me`) grouped by lifecycle: **Draft / Open / Closed**, plus a Create-study CTA. **Auditor mode** — **Assigned** (from `study_assignments`) / **In progress** (`auditor_sessions` in progress) / **Completed** (sessions complete), plus join-by-code entry. Investigators have a study dashboard, not yet grouped by status.
- **[Not started]** **Personal analytics dashboards** `[8/DASH-6]`: auditor view of their own audit activity; investigator per-study combined analysis + graphs across all audits of a study.
- **[Not started]** **"Live conversations" tab** `[4]`: browse ongoing / collected conversations in a study (a scoped-down step toward realtime `DASH-5`). The study's Data page lists collected conversations.

**Exit criteria**
- Each profile lands on its own dashboard; study buckets populate correctly from the Phase 1 assignment model.
- Auditor and investigator analytics render from real collected data.
- Live-conversations tab lists in-progress and collected conversations for a study.

---

## Phase 3 — Server-side enforcement & resilience
**Effort: M · Depends on Phase 1 · Completes the Public MVP milestone**

**Goal.** Move limits and audit state from "UI-only / lossy on refresh" to enforced and
durable — the last correctness gaps before public exposure.

**Work items**
- **[Not started]** **Server-side per-conversation turn/time enforcement** `[MOD-4]` (per-session ceiling `MOD-7` already done). The relay limits requests per user and per IP only.
- **[Not started]** **Deep resume of an in-progress audit** `[AUD-8]`: persist span highlights + partial questionnaire so a mid-audit refresh restores state.
- **[Done]** **Interrupted-streaming contract** `[13/EVAL-6]`: define and implement how a stopped-mid-way reply is stored in the append-only event log; add a clear data contract + tests. A stopped reply keeps its partial text and is marked interrupted.

**Exit criteria**
- Turn/time limits enforced by the relay, not just the UI; verified with a test that bypasses the client.
- Mid-audit refresh restores highlights and partial questionnaire answers.
- Stopping a stream persists the partial message deterministically, covered by tests.

---

## Phase 4 — Audit/highlighting fixes & setup rework
**Effort: L · Depends on Phase 1**

**Goal.** Fix the broken highlighting experience and rebuild the study-setup / question-builder
surfaces that are currently out of proportion.

**Work items**
- **[Done]** **Highlighting rework** `[17/EVAL-3]`: make overlapping highlights visually distinguishable; add an optional per-highlight comment; fix multi-span (multi-point) highlighting. Each highlight has its own colour; overlaps are drawn stronger with an underline in the second colour; several highlights per message and across bullets; an optional comment per highlight (saved as `explanation`); unfinished highlights survive a reload (2026-12-12).
- **[Done]** **Condensed long highlights** `[18]`: show full text on hover when a long highlight is condensed. Numbered chips, shortened to about 60 characters, with the full text (and comment) on hover or focus.
- **[Done]** **Click-to-scroll** `[19]`: clicking a highlight scrolls the chat to bring that span into focus. Also outlines the passage while its chip is hovered; works in the questionnaire step and on the end screen too.
- **[Done]** **Setup screen reorganization** `[1/UX-1]`: cleaner, more organized study-config layout. The editor's sections are grouped Set up / Collect / Launch, each marked ✓ or with its number of problems; each section is titled sub-cards with one line of help and Back / Next; the questionnaire has its own section; Share became Review & share, with a one-page summary of the study (2026-12-11).
- **[Done]** **Audit-question builder** `[20/SC-7]`: right-size the title bar/questions, add multi-page questionnaires, build a proper in-app survey maker. Compact question rows that expand into an editor; page tabs with titles and descriptions; move, duplicate and move to another page; choices keep their values (editing the fairness scale no longer replaces its 1–6); dropdown, yes/no and number questions; a preview of the real questionnaire. The auditor's questionnaire has smaller text and a progress bar across pages. Built on `survey-core` only (SurveyJS Creator is a paid product) (2026-12-11).
- **[Done]** **Editable principles + sidebar message** `[16]`: add/remove conversation "principles" and the sidebar guidance message.
- **[Not started]** **More template questionnaires** `[21/SC-8]` beyond the fairness/bias pair. Only fairness and bias exist.
- **[Not started]** **Collapsible sidebar** `[14]`.

**Exit criteria**
- Overlapping/multi-span highlights render correctly with optional comments; click-to-scroll and hover-to-expand work.
- Setup and question-builder screens are reorganized; multi-page questionnaires author and render.
- Principles and sidebar message are editable in setup and reflected at runtime.

---

## Phase 5 — Remote auditors & robust connectors
**Effort: M · Depends on Phase 1**

**Goal.** Support auditors on a **different machine** from the investigator, and replace
generic HTTP relay calls with official provider SDKs.

**Work items**
- **[Partly]** **Remote auditor model access** `[3]`: surface model setup/pull (Ollama pull or WebLLM) on the **auditor** side so auditors on their own machine have model access. WebLLM studies run in the auditor's browser (the public demo does); auditor-side Ollama setup not built.
- **[Not started]** **Official SDK connectors** `[11]`: replace generic HTTP calls for OpenAI / Anthropic / Gemini with `openai`, `@anthropic-ai/sdk`, `@google/generative-ai` (extends `MOD-2`). The relay still uses plain HTTP requests.
- **[Partly]** **vLLM path** `[MOD-2]`: formally test and document the vLLM route. Supported and documented (`VLLM_URLS`); not yet tested against a real vLLM server.

**Exit criteria**
- An auditor on a separate machine can pull an Ollama model or run WebLLM and complete a study.
- Cloud providers route through official SDKs with streaming intact; existing tests updated/green.
- vLLM documented with a tested reference config.

---

## Phase 6 — UX sweep, responsive & a11y
**Effort: M · Depends on Phases 2 & 4**

**Goal.** Finish the cohesive design system across the app and make it responsive and
accessible.

**Work items**
- **[Not rechecked]** **UX-rework steps 2–6** `[UX-1..5]`: auditor chat polish → investigator wizard polish → responsive layout → accessibility sweep.
- **[Not rechecked]** **shadcn/Tailwind consistency pass** `[D1]`: with the library swap already done in Phase 1B, tighten spacing/typography tokens, component variants, and responsive utilities across all screens for a cohesive system.
- **[Not started]** **Tutorial rework**: condense the multi-step tutorial into a short, skippable, once-per-session flow; stop re-prompting on every audit sub-step (reconfirmed in Phase 1B QA, finding B2; see `PLAN.md` §7).
- **[Partly]** Remaining bug/polish: floating "personal info" tooltip-bubble bug, `DEP-2` study-scoped local timer/conversations (currently global in IndexedDB mode). Local timer and conversations are now study-scoped; the tooltip bug was not rechecked.

**Exit criteria**
- Design system applied consistently across auditor + investigator surfaces.
- Layout is responsive at common breakpoints; a basic a11y pass (keyboard nav, contrast, labels) is clean.
- Tutorial condensed; tooltip-bubble bug resolved; local mode is study-scoped.

---

## Phase 7 — Arena (two-model comparison)
**Effort: L · Depends on Phase 3 · V1 feature**

**Goal.** Deliver the flagship V1 capability: blind two-model comparison.

**Work items**
- **[Not started]** **Two-model study config** `[SC-12]`.
- **[Not started]** **Blind pairwise choice** in the auditor flow `[AUD-9]`.
- **[Not started]** **Pairwise preference capture** `[EVAL-5]`.
- **[Not started]** **Parallel dispatch** for two models in the relay `[MOD-5]`.

**Exit criteria**
- An investigator can configure an Arena study; auditors make blind pairwise choices.
- Preferences are captured and exportable alongside existing evaluation data.
- Relay dispatches both models in parallel with streaming.

---

## Phase 8 — Packaging & open-source readiness
**Effort: M · Depends on all prior phases · Completes V1**

**Goal.** Make the project publishable and contributor-ready.

**Work items**
- **[Not started]** **Finish TypeScript adoption** `[D2]`: convert remaining files, tighten `tsconfig`, and emit `.d.ts` types for the published package (consumers expect types).
- **[Partly]** **npm library release** `[12/DEP-4]`: prepare the app/component for publication. The package builds in CI; name, `private` flag and version still to decide.
- **[Done]** **Pin Node `engines`** in `package.json` (guard against future Node-major build breaks; `PLAN §10`). `node >=22` in both package files.
- **[Done]** **Code cleanup & organization** `[9]`. The architecture cleanup (C0–C6).
- **[Partly]** **Comment every source file** `[10]` for the open-source release. 90 of 120 source files start with a header comment.
- **[Done]** **Relay supertest coverage** for the new Ollama endpoints (deferred in `PLAN §4.2`). `server/__tests__/relaySecurity.test.js` covers `/api/models` and `/api/ollama/pull`.
- **[Done]** **Hosted-demo guardrails** `[DEP-3]`: throwaway data + guardrails for a public demo instance. The demo keeps its data in the visitor's browser, opens on a guided example that needs no model, offers a live chat with an in-browser model as an optional step, and starts fresh each visit.

**Exit criteria**
- Publishable npm component with docs; installs and runs in a clean project.
- Source is organized and commented; relay endpoints have test coverage.
- Hosted demo runs with guardrails and disposable data.

---

## Out of scope for V1 (Later / Phase G)

Tracked in `PLAN.md` but **not** scheduled before V1 (none started as of 2026-12-11):
image generation + annotation (`MOD-6`, `SEC-5`); near-real-time observability and richer
in-app analysis (`DASH-5`, `DASH-6`; the findings page is done); span category taxonomy (`EVAL-4`, done 2026-12-25); Prolific completion
handoff (`AUD-10`); multi-language UI (`DEP-5`).

---

## Coverage note

Every open item in `PLAN.md` §5 and §6, plus the "Remaining" columns of §4, maps to a phase
above (or is explicitly listed as post-V1). The `§6.A` account rework is intentionally the
earliest large phase so that role dashboards (Phase 2), remote auditors (Phase 5), and the UX
sweep (Phase 6) are built once on the final model rather than retrofitted.
