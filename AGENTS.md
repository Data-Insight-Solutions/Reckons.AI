# Reckons.AI — Instructions for coding agents

**This file governs every coding agent that works in this repository — Claude Code, Codex,
Cursor, Gemini CLI, a local Ollama agent in `scripts/offline/`, any of them.** `CLAUDE.md` is a
symlink to this file so that Claude Code and the `AGENTS.md` convention load the same bytes.
If you are an agent and you are reading this, these rules apply to you.

> **Why this file is named this way.** It was `CLAUDE.md` only, which meant agents that read
> `AGENTS.md` by convention started work having seen none of it. In September 2026 a Codex
> session did careful, well-tested work in this repository and still diverged on three things
> this file governs: it left everything uncommitted (so no CI gate ever ran), it added a new
> top-level navigation tab, and its handoff carried a validation claim that went stale. None of
> those are capability failures. They are all things this file says and that file never said to
> anyone but Claude. Renaming it was the fix.

## The five rules that are most often missed

1. **Never push to `main`, and land work through a PR.** Feature branch → push → PR (base `dev`,
   not `main`) → CI green → Matt merges. Work that sits uncommitted in the working tree has
   been checked by nothing: `npm run check`, the unit suite, `md-align`, `graph-lint` and
   `build:verify` all run in CI and all block. See "Branch + PR workflow" below.
2. **Product shape is Matt's decision, not yours.** Adding a route is fine. Adding a *top-level
   navigation tab*, renaming a core concept, or changing what the product IS are decisions to
   propose, not to make. When in doubt, build it where the user already goes.
3. **Plan in the graph first.** The feature must exist in `static/reckons-roadmap.ttl` before you
   build it, and its status must be updated in the same branch as the code.
4. **Say what is not true.** Report failures as loudly as successes, and date any claim that can
   go stale ("3042 tests passed" is true for about a day). See "Honest status" below.
5. **The local deputy executes; Claude oversees.** (Matt, 2026-12-09.) The default path for any
   request is a Reckons.AI job on the home server, run by the current local deputy (qwen4-160k via
   `npm run local:claude`) and queued with `scripts/agent/queue.ts add` or `kb_job_enqueue`. Claude
   is the overseer and administrator of the machines and network: it designs the work, writes the
   brief and its done-tests, reviews what the deputy returns, and operates the services. Claude is a
   paid cloud service and must never be the only way to do something: every function needs a path
   that works over SSH on the home server with `npm run local:claude` alone, so nothing Claude sets
   up lives only in its own session. Claude does work itself only where the deputy cannot (cross-file
   architecture, deciding process, security-sensitive changes), and says so. The routing ladder
   (F74.3) still decides the tier: a rule a script can check never goes to a model at all. Opus
   **triages** the deputy's output; it does not redo what the deputy already did.

## Project

This is **Reckons.AI**, a personal knowledge base app built on SvelteKit + TypeScript + Dexie (IndexedDB). The local directory name is `tripleNotes` but the product is called Reckons.AI.

## Knowledge Base Context (MCP)

This project has its own Reckons.AI MCP server configured (`reckons`). It exposes knowledge bases that describe the product itself:

- **Roadmap** — Feature status, planned work, design decisions, dependencies. Check this before starting new features.
- **Production** — Tech stack, test suite health, architecture, source types, MCP tools. Links test files via `kpred:tested-by`.
- **Features** — User-facing feature documentation (ingest, review, graph, Shelly, compare, multi-KB, safety, etc.)
- **Architecture** — Design decisions, TTL-first docs strategy, standards alignment, deployment, style conventions, markdown migration tracker.
- **Testing** — Test suite docs as interactive stories with ordered steps, screenshots, and assertions.
- **Codebase** — Module structure, file links (`kpred:has-file`), cross-KB leaps. Covers all git-tracked source files.

### When to query the KBs

- **Before planning new work**: `kb_search` the Roadmap KB for the feature area. Check if it's already planned, in progress, or done.
- **Before modifying architecture**: `kb_search` the Production KB for the component. Understand dependencies.
- **When asked about features**: `kb_search` the Features KB for how things work.
- **When touching code files**: `kb_search` the Codebase KB to see which module owns the file.
- **At the start of a session**: `kb_stats` to see current state.

Public examples must be generic and purpose-built for Reckons.AI. Keep personal notes, grant applications, external-project sites and sharing drafts outside this public repository. Regression tests use synthetic transcripts, never copied personal captures. Every pushed branch is public; keeping content outside a site deployment folder does not make it private. EXCEPTION (Matt, 2026-11-11: "I'm fine with data cross over and duplication in the Reckons.AI repo, I am acting as Data Insight Solutions LLC, when writing Reckons.AI anyhow"): the Data Insight Solutions website's PUBLISHED pages and posts may be shipped as one generated example space (`static/starter-data-insight-solutions.ttl`, `scripts/starter/build-site-space.ts`), because he publishes both; its drafts, workspace files, config and contact address never are. EXCEPTION (Matt, 2026-11-19, F304 `kpred:decided`: "Unlisted Reckons.AI example (Recommended)"): the personal showcase `static/starter-matthew-roe.ttl` and its personal space `static/starter-matthew-roe-personal.ttl` are public examples — unlisted is not private; the files are in this repository — and hold only what he chose to be public (his resume captions and the hobbies he named; no pictures of his children, nothing from his private workspace).

### Keeping KBs up to date

The KBs are symlinked from `static/*.ttl` files in this repo. When you complete a feature or change the roadmap:

1. Update the relevant `.ttl` file in `static/` (e.g., `reckons-roadmap.ttl`, `reckons-production.ttl`, `docs-features.ttl`, `reckons-codebase.ttl`)
2. The MCP server watches for file changes and auto-reloads — no restart needed.

### MCP tools available

- `kb_list_kbs` — List all KBs with triple counts
- `kb_search(query, kb?)` — BM25 full-text search
- `kb_get_entity(entity, kb?)` — All triples about an entity
- `kb_list_entities(kb?)` — List all entity IRIs
- `kb_stats(kb?)` — Triple/entity/source counts
- `kb_subgraph(entity, hops?, kb?)` — N-hop neighbourhood
- `kb_reckoning(situation, target, kb?)` — AI-grounded Situation-Target-Proposal
- `kb_git_status(commits?, diff?)` — Current branch, staged/modified files, recent commits
- `kb_check_plan(work, commits?, kb?)` — Check work alignment against KB entities
- `kb_pending(kb?)` — List queued proposals from pending.jsonl
- `kb_git_diff_triples(ref?, kb?)` — Cross-reference git changes with KB entities
- `kb_alignment_score(ref?, work?, kb?)` — Quantitative alignment score (0–1) with per-dimension breakdown
- `kb_compress(query, budget?, hops?, kb?)` — Compressed KB context for LLM prompts (~60-70% token reduction)
- `kb_local_extract(text, source?, kb?)` — Extract triples via a LOCAL Ollama model (opt-in via `OLLAMA_BASE_URL`); returns proposals only, never writes to a KB
- `kb_local_summarize(entity?, text?, kb?, budget?)` — Summarize an entity subgraph or raw text via a LOCAL Ollama model (opt-in via `OLLAMA_BASE_URL`)
- `kb_generate_page(prompt, kb?, section?, slug?, title?, template?, budget?)` — PROPOSAL ONLY: draft a WebPage markdown document (frontmatter + body) grounded in the graph via the kb_compress pipeline, generated by a LOCAL Ollama model (opt-in via `OLLAMA_BASE_URL`); never writes to a KB or file
- `kb_entity_markdown(entity, kb?)` — Deterministic (no LLM) rendering of one entity as WebPage markdown from its triples; works without `OLLAMA_BASE_URL`
- `kb_job_list` — The local jobs that can be queued (`static/reckons-jobs.ttl` + schedules file): tier, purpose, last run, state. **Check here before running any long job (e2e, benchmark, research, batch analysis) inline.**
- `kb_job_enqueue(name, args?)` — Queue one defined local job by name (never a command); returns the queue id. Works with no worker running; it waits until `npm run agent:watch` starts one.
- `kb_job_status(id? | name?)` — queued / running / done / failed, exit code, last 40 log lines, and the full log path
- `cad_generate(spec, out?, kb?)` — F299.4: build a part-spec entity (`p:part-kind` + `p:param-*`) into STEP/STL/GLB + a receipt via the F299 chain — build123d geometry, Blender render; origin "modelled from parameters"
- `blender_render(glb, resolution?, azimuth_deg?, elevation_deg?, distance_factor?, out?)` — Render a GLB model headlessly to a verified PNG + `render-receipt.json`; the black-frame guard decides the image is an image; the receipt hashes the input and output

### Git analysis workflow

Use `/check-plan` or the individual tools to maintain alignment between code and KBs:

- **Before starting work**: `kb_check_plan` to verify alignment with the roadmap
- **After significant changes**: `kb_git_diff_triples` to find affected KB entities
- **Before proposing KB updates**: `kb_pending` to avoid duplicates
- **Proposing updates**: `kb_add_note` with `type`/`priority`/`agent` metadata
- **Measuring alignment**: `kb_alignment_score` for a quantitative 0–1 score across 4 dimensions
- **Drift detected**: use type `'drift-warning'` + priority `'high'`

### Pre/Post review workflow

Use `/pre-review` and `/post-review` to capture KB snapshots before and after code changes:

- **Before making changes**: `/pre-review <description of planned work>` — captures a baseline snapshot of KB entities, alignment score, and test/file links
- **After making changes**: `/post-review` — compares current state against the pre-review snapshot, showing entity changes, status transitions, new test coverage, and alignment score delta
- This gives the user a structured before/after view of how code changes affect the knowledge base

### CI/CD KB Watch

The `.github/workflows/kb-watch.yml` workflow runs on every push/PR to main:

1. Builds the MCP server and sets up the workspace
2. Runs `scripts/kb-align.ts` to compare code changes against KB plans
3. Posts an alignment report as a PR comment (for PRs)
4. Writes a step summary with alignment score, discrepancies, and drift warnings
5. Saves a KB snapshot artifact for post-action comparison

The alignment score is a composite of 4 dimensions (30% coverage, 30% status alignment, 20% dependency respect, 20% scope discipline). Commits that don't match any planned KB work are flagged as unplanned.

### Branch + PR workflow (required)

**Never push directly to `main`.** All changes — including agent work, KB/TTL edits, and docs — land via:

1. Feature branch (`fix/…`, `feat/…`, `chore/…`) or agent worktree branch
2. Push the branch, open a PR (`gh pr create`)
3. CI green (unit tests, build, md-align; visual smoke once available) before merge
   **Into `dev`** (Matt, 2026-12-31): CI does not run the browser tests on the pull request. Run the ones for
   what you changed on your own computer first (`npx playwright test <files> --project=desktop-chrome`, Node 24),
   and name them in the PR with the count and the date. CI runs the full set on `dev` after the merge; a failure
   there is fixed before anything else is merged.
   **Into `staging` and `main`** the full set runs on the pull request, and must be green.
4. The user merges, or explicitly approves a merge

Production deploys from `main` on every push — an unreviewed push is an unreviewed deploy.

**Default PR base is `dev`, NOT `main`.** The pipeline is `dev → staging → main` (F33). Feature PRs target **`dev`**; only deliberate, approved promotions go to `main`. Branch protection is **not yet enforced** on any branch (audited 2026-07-11) and will be enabled at launch (see F33 `enforcement-plan`) — so until then the guardrail is behavioral: **before merging any PR, verify its resolved base branch** (`gh pr view <n> --json baseRefName`) — `gh pr edit --base` can silently fail, and a mis-targeted merge to `main` deploys straight to production. Never merge to `main` without explicit production intent.

### Graphs are the plan and source of truth

The TTL graphs in `static/` are the canonical plan and system description — code follows the graphs, not the other way around:

- **Before building**: the feature/phase must exist in `reckons-roadmap.ttl` (status `planned`/`in-progress`). Plan changes are TTL edits, committed like code.
- **After shipping**: update the entity status + description in the same branch as the code.
- **Findings and proposals** (discrepancies, suggestions, drift): don't just report in chat — propose them as pending graph entries for in-app review. Append JSONL lines to the app workspace's `knowledge.pending.jsonl` (`{ subject, predicate, object, note?, type?: observation|question|suggestion|status-update|drift-warning, agent?, priority? }` — see `drainWorkspacePending` in `src/lib/stores/workspace.svelte.ts`), or use `kb_add_note` when the MCP server is connected. The app imports them as pending facts for human review.
- **Docs sections generated from graphs** (`content/` via `scripts/docs-pages.ts`): edit the TTL, regenerate, never hand-edit generated pages.

### Picking up mid-stream? Read `HANDOFF.md` FIRST

If the user says "continue" (or a scheduled/cloud session starts with no context), read
**`HANDOFF.md`** (repo root) before anything else. It names the active branch, the current
task, what has already been found (so you don't re-derive it), and the decisions that are
Matt's to make rather than yours. Keep it current when you hand off.

### Honest status — always (kb:honest-status)

**Never describe a control, feature, or capability that does not exist yet.** Distinguish what is BUILT from what is INTENDED *at the point of each claim*, not in a footnote. Aspiration written in the present tense is a lie with good manners.

- This bites hardest in `SAFETY.md`, `COUNSEL-BRIEF.md`, and anything user-facing. Overclaiming a control we cannot exercise is itself a liability. (Real incident, 2026-07-12: `SAFETY.md` was written saying "we gate publishing" while F66 was merely `planned` — publishing is in fact ungated — and claimed the ethics preamble "cannot be overridden" when it is open-source code anyone can delete. Both fixed.)
- `kpred:has-status` must reflect reality. A feature is not `functional` because we wish it were.
- **Report failures as loudly as successes.** The safety attestation deliberately records its own failing control; a log that is always green is not a record. If tests fail, say so with the output. If a step was skipped, say that.
- Say the weakness out loud, in the sentence that describes the thing.

### Work tiering — route the task before you do it (F74.3)

Before doing any recurring task yourself, route it to the **cheapest tier that can do it correctly**. Take the first test it passes:

1. **Script tier** — the answer is checkable by a rule ("does this path exist", "does this parse", "is this status in the enum"). Write deterministic code: zero tokens, zero hallucination, runs in CI, fails loudly. `scripts/offline/graph-lint.ts` is the model.
2. **Agent tier** — the answer is judgment over language, and being wrong is cheap because the output is a **proposal a human gates** (first-pass code review, drafting a description, staleness reads). A local Ollama model, always inside a scripted harness: **ground → prompt → validate → emit-proposal**. It writes to `knowledge.pending.jsonl`, *never* to source or TTL. `scripts/offline/describe-entities.ts` is the model.
3. **Opus** — cross-file architectural reasoning, deciding process, triaging the queue the other tiers fill, and writing code that lands.

**Offloading is not free.** A local job that emits 30 findings of which 25 are noise moves cost from generation to *triage* rather than removing it; deterministic checks have zero triage cost because they're right by construction. So **prefer growing the script tier over the agent tier**, and measure with `npm run session:tokens`.

**Upgrades run on the opposite side (Matt, 2026-11-04).** Claude upgrades the LOCAL stack (Ollama, local
models and their defaults, GPU drivers, generation tools, the deputy harness); the local deputy upgrades the
CLAUDE side (Claude Code, the Anthropic SDK, model IDs, MCP connectors). No side upgrades itself, so a broken
upgrade still has a working side to diagnose and roll it back. Record version before and after, the passing
check, and the rollback. Full rule: `kb:work-tiering` in the roadmap.

**Promotion ladder**: anything Opus does twice becomes an agent job or a script; anything an agent gets right *reliably* is demoted to a script — reliability proves the rule was expressible. Opus designs the harness; the local model is a plugin inside it (the PR #43 devstral lesson: local models hallucinate conventions and mangle serialization, so ground-first and validate).

Jobs live in `static/reckons-jobs.ttl` (the source; each `ktype:OfflineJob` has a `kpred:job-tier`, a `kpred:command`, `hnav:order`). `npm run offline:all` runs script tier first; `npm run offline:all -- --tier=script` runs only the free ones.

### RUN THESE — the offline tools are not optional reading

**This section exists because the doctrine above did not work on its own.** On 2026-07-18 a session
read the tiering rules at startup and then did an entire multi-hour analysis at Opus tier anyway —
never once invoking the local models sitting idle on `localhost:11434`. Philosophy does not change
behavior; commands do. So: **before doing a recurring task yourself, run the job that already does
it.** Ollama is opt-in per-command via `OLLAMA_BASE_URL=http://localhost:11434` (check it is up with
`curl -s localhost:11434/api/tags`; if it is down, say so rather than silently falling back to Opus).

| When | Run | Tier |
|---|---|---|
| **Start of any work session** | `npm run offline:all -- --tier=script` | script — 11 checks, ~60s, zero tokens |
| **MCP graphs missing/empty, or fresh clone** | `bash scripts/setup-reckons-workspace.sh` | script — rebuilds both workspaces, fails loudly on dangling links |
| **Entities missing `kpred:description`** | `OLLAMA_BASE_URL=http://localhost:11434 npx tsx scripts/offline/describe-entities.ts --limit=10` | agent — drafts prose |
| **You are about to judge many items one by one** (which meaning, which class, keep or split) | build a task file (items + one question + a JSON schema), then `npx tsx scripts/agent/local-panel.ts --task=task.json` — only non-unanimous items come back to you. `scripts/offline/term-senses.ts --word=node` is a worked example. Watch it (and every other local call) with `npm run agent:watch` | agent — local panel |
| **Any UI change, before calling it done** | `npm run visual:local -- --serve=http://localhost:<branch port> --paths=/kb` | script — the page on a COPY of your real browser data; private output, copy deleted |
| **Visual regression prod↔dev** | `npx tsx scripts/offline/visual-diff.ts --base=… --head=…` | agent — local VLM |
| **Checking a TTL parses / graph invariants** | `npx tsx scripts/offline/graph-lint.ts` | script |
| **"Is this claim true?" in README/SAFETY.md** | `npx tsx scripts/offline/claim-audit.ts --pending` | script |

**Local code review was retired 2026-10-13** after 0 true findings in 49 (qwen3-coder and devstral-small-2, which missed both real bugs in its trial); PR review is done by Sonnet/Opus. `scripts/offline/code-review.ts` remains for hand re-runs only.

Agent-tier jobs emit **proposals only**, into `reckons-workspace/knowledge.pending.jsonl` — they
never edit source or TTL. **Triaging that queue is Opus's job, and it is real work**: a local review
of one branch produced 22 findings of which roughly a third were actionable, so read them, accept
the real ones, and reject the rest out loud rather than merging them wholesale. A worked example —
qwen3-coder flagged `restoreSnapshot` for trusting its input unvalidated (accepted: it was a
graph-wipe path, now guarded and tested), while two other findings on the same file misread
deliberate design and were rejected.

Local models installed here (checked against `/api/tags` 2026-12-28; Matt removed
`mistral-small3.2:24b` and `nuextract` on 2026-12-22): `qwen4` (56.4B Q4_K_M, 37 GB, native context 1,048,576,
vision+tools+thinking; `qwen4-160k`, the deputy, is the same weights), `gemma3:27b` (17 GB) for extraction
and prose, `qwen3-coder` (18.6 GB) for code, `qwen2.5vl:7b` visual, `nomic-embed-text` embeddings, `muse-glimmer:30b-q8_0`
(31 GB, not yet measured here) and `mistral-5-nano` (53 GB, larger than this host's VRAM or RAM, so nothing routes
to it). `npm run models:check` says whether every model a job names is installed; trust it over this paragraph.
Pick by job kind, not by name: the table is data in `static/reckons-jobs.ttl` (`ktype:ModelRoute`)
and `scripts/agent/model-routing.ts` applies it with a per-model room gate. **Do not swap the
extraction model without a bench:** `gemma3:27b` measured 72% strict recall and `qwen3-coder` 39% (2026-09-04), and Matt
had `gemma3:27b` put back for that reason. **Gate consequence, measured 2026-12-06, decided the same day (Matt):** qwen4 at 37 GB
exceeds this host's 31 GiB of system RAM, so the size-based gate can never pass a routed job naming qwen4 on the
system-RAM path — the gate now counts free VRAM (nvidia-smi, summed over GPUs) as well, so the deputy enters
only through GPU memory and can never become a system-RAM-only load (the 2026-11-04 OOM class). Short VRAM
means the job waits; it never falls back.

### Reusable local security checks (F172.1)

- Run `npm run host:check` for local device audits. This is a prebuilt script-tier capability,
  not a reason to improvise host enumeration or install a monitoring server.
- Default stdout contains aggregate counts only. Full evidence is written with mode 0600 under
  `$XDG_STATE_HOME/reckons/security-audit/` (default `~/.local/state/`), outside any Git checkout.
  `--pending` writes a private proposal snapshot there, never to the repository review queue.
  Use `--details` only when the user requests device evidence in a private local session; never
  paste that output into commits, PRs, public graphs, fixtures, or shared agent logs.
- Configure deliberate listener exceptions and required mounts in the private file
  `$XDG_CONFIG_HOME/reckons/host-health.json` (default `~/.config/`). Its optional fields are
  `allowedListeners` (objects with `protocol`, `port`, and a nonempty `reason`) and
  `criticalMounts` (absolute paths). Defaults grant no listener exceptions and require no mounts.
- `--deep` opts into bounded package-integrity inspection. `--check` returns 1 for findings and
  2 for unknown/skipped evidence; a default advisory run does not gate application CI on the host.
  No probe uses sudo, changes settings, starts services, scans the LAN, or repairs anything.
- For security audits and dependency work, run `npm run security:dependencies`. This explicit
  online check submits dependency metadata to the configured npm registry and checks every
  Git-tracked npm lockfile. Full versions, advisory links, inheritance and suggested fixes stay
  in the private report; highlight high/critical findings and incomplete projects to the user.
  Lockfile runtime/development placement is not proof of deployed reachability. A suggested fix
  may conflict with overrides or require a major upgrade; review it before changing packages.
- Share the generic capability and synthetic tests. Keep device inventories, private policy,
  user paths, service names, security posture and raw scan artifacts out of public material.

### TTL-first documentation policy

This project uses TTL knowledge bases as the primary documentation format. **Do NOT create new docs/*.md files.** Instead:

- **For feature/design docs**: Add entities to the appropriate TTL KB (roadmap, features, architecture, integrations)
- **For code conventions**: Use inline code comments near the actual code
- **Query before reading**: Use `kb_search` to find information before reading raw files
- **Existing markdown**: `docs/*.md` files are being migrated to TTL. Check `kb_search("migration status", kb="architecture")` for current state
- **Must stay markdown, and WHY each one** — the list is here so a root-level `.md` is either on
  it or is a candidate for deletion. Two were not on it and had rotted unnoticed for eleven weeks
  (ROADMAP.md stopped at F23 while the graph reached F216; AUDIT.md still claimed the ethics
  preamble went into "all LLM prompts", false since 2026-08-14). Both were removed 2026-09-23.

  | File | Why it cannot be a graph entity |
  |---|---|
  | `AGENTS.md` (+ `CLAUDE.md` symlink) | Agents read it before they can query anything. A rule inside the thing it governs cannot bootstrap. |
  | `HANDOFF.md` | Read first by a session with no context, including cloud runs that have no MCP server yet. |
  | `HANDOFF-ARCHIVE.md` | Retired handoffs. Kept because the incidents in it are cited as evidence; it is history, not instruction. |
  | `COUNSEL-BRIEF.md` | A legal/responsibility statement. `claim-audit` verifies it, so it must stay a surface that check can read. |
  | `MEMORY.md` | Loaded into an agent's context by the harness, outside this repo's control. |
  | `README.md` | GitHub renders it. There is no alternative. |
  | `CONTRIBUTING.md` | GitHub community standard; linked from the PR and issue flows. |
  | `SAFETY.md` | Human-readable safety statement; the graph mirrors it in `kb:content-safety`. |
  | `SETUP.md` | Install instructions someone follows BEFORE the app or its docs site exists to be read. |
  | `.claude/commands/*.md` | Claude Code loads them from disk by path. |

  **The roadmap is `static/reckons-roadmap.ttl` and the pages generated from it — not a
  markdown file.** Anything else new at the root needs a row above or it does not belong there.

### KB predicates convention

- `kpred:tested-by` — Links a Production KB feature entity to its test file (repo-relative path, e.g., `src/lib/rdf/__tests__/diff.test.ts`)
- `kpred:has-file` — Links a Codebase KB module entity to its source files (repo-relative path)
- `kpred:has-status` — Feature lifecycle: `speculative` → `planned` → `in-progress` → `scaffolded` → `functional` → `production`. **SIX, not five** — this line said five until 2026-09-18, and a session that hardcoded the enum from it silently skipped every `in-progress` feature in a constraint check instead of failing. The authority is `static/reckons-vocabulary.ttl`, where each status carries its `skos:notation` and its `hnav:order`; read the rank from there rather than from this sentence, the way `graph-lint` does. (`in-progress` is recorded in the graph as de-facto rather than designed.)
- `kpred:depends-on` — Feature dependency (alignment scoring checks these are met)

## Code Conventions

- **CSS**: Use CSS variables (`--accent`, `--surface`, `--font-mono`, etc.) from `docs/STYLE_GUIDE.md`
- **bits-ui**: Always `:global(.unique-class)` for CSS targeting
- **Z-index scale**: node-labels=10, panels=300, Shelly=350, SearchBar=390, NavBar=400, MergeReview=500
- **LLM providers**: claude, openai, gemini, ollama, wasm, mock, manual, openrouter, chrome-ai
- **Review statuses**: pending, pending-removal, confirmed, refined, rejected, superseded
- **Embedding model**: BGE-small-en-v1.5 (33MB, 384d, q8) via `src/lib/embed.ts`
- **Content safety**: `ETHICS_PREAMBLE` is injected by PURPOSE and LOCALITY, not everywhere (`ethicsPreambleFor` in `safety/content-policy.ts`). **Sharing always carries it** — a published persona keeps it even on a local model, because locality says nothing about who reads the output. Remote conversation carries it. **Local-only usage does not** (`kb:tenet-private` — a private graph makes no claim on anybody), and neither do structured-output prompts, where `filterBlockedStatements` already vets every written statement deterministically. Unclassified providers default to remote, so forgetting to classify one keeps the preamble rather than dropping it. Changed 2026-08-14; it previously said ALL prompts, which cost ~121 tokens per call on paths with no beneficiary.

## Integration Boundaries (read before adding a "backend")

- **Reckons.AI is local-first with NO general backend.** Do not treat n8n (or any single service) as *the* backend for all things Reckons.AI. n8n is an **optional, per-user automation layer**: a user connects their own self-hosted n8n instance to enable *personalized* automation/integration flowing **into and out of** their Reckons.AI — e.g. the contact form (`src/lib/integrations/n8n/contact.ts`) posts to *their* webhook. The app itself stays static/offline-first; n8n owns web *side-effects*, not core state.
- **All integrations are optional and per-user, behind `settings.*`** and (eventually) the Integration Plugin SDK (roadmap F61). When a feature "needs a server", first ask whether it can be local/offline; if not, make it an opt-in integration, never a hard dependency of the core app.
- Cloud-automation providers (Zapier, Power Automate, …) are *future alternatives* to self-hosted n8n, not replacements for local-first behavior.

## Testing

- Unit tests: `npx vitest run`
- Visual tests: `npx playwright test --config=playwright.visual.config.ts`
- Full local suite: `bash tests/bench/run-local-suite.sh`
- MCP server: `cd mcp-server && npm test`
- KB alignment: `npx tsx scripts/kb-align.ts --skip-e2e`
- KB snapshot: `npx tsx scripts/kb-snapshot.ts --output snapshot.json`

## Claude Code Commands

- `/check-plan` — Check current work against KB alignment (score + drift)
- `/kb-align` — Run tests, compare results against Production KB, write pending entries
- `/pre-review <work>` — Capture KB snapshot before code changes
- `/post-review` — Compare current state against pre-review snapshot

## Key Directories

- `src/lib/rdf/` — Core RDF types, diff, semantic-diff, normalize-entities, serialize, currents
- `src/lib/stores/` — Svelte 5 rune stores (kb, settings, ingest, disambiguation, workspace)
- `src/lib/publish/` — Graph-first site publishing (WebPage nodes ↔ content/*.md round-trip, Sveltia CMS wiring)
- `src/lib/components/ui/` — shadcn-svelte primitives (badge, button, card, separator, skeleton)
- `src/lib/integrations/llm/` — LLM backends (claude, wasm, extractor, providers)
- `src/lib/integrations/github/` — Repo ingest
- `src/lib/safety/` — Content policy, ethics preamble
- `mcp-server/` — Standalone MCP server (Node.js, N3.js)
- `cli/` — `reckons` terminal/audio CLI (shell commands + smart-glasses listen mode)
- `static/*.ttl` — Documentation and reference KBs
- `content/` — Generated markdown pages (from docs TTLs via `scripts/docs-pages.ts`) — do not hand-edit
- `tests/bench/` — Ollama LLM benchmarks and scoring
- `scripts/` — KB alignment, snapshot, docs-page generation, and workspace setup scripts
