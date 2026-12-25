# Project skills — context transfer

This project (`D:\Play Store\robo-chart-pal-31136dcb`, a Capacitor/React trading app) has five skills installed in `.claude/skills/`. Use them in the situations below.

## 1. `ponytail` — default style for coding work here
- **When:** any code task — writing, fixing, refactoring, reviewing, picking dependencies. Also on any prompt that says "ponytail", "be lazy", "simplest solution", "yagni", or complains about bloat/over-engineering.
- **What it does:** forces the smallest change that fully solves the task; replies end with what you skipped and any risk the user needs to know.
- **Levels:** `lite`, `full` (default), `ultra`. Pair with this app's AGENTS.md rules — ponytail does not override the project's architecture invariants.

## 2. `unslop` — visual polish on React/Tailwind/HTML/CSS UI
- **When:** user asks to unslop, polish, clean up, or redesign a screen so it stops looking AI-generated; or you see tells like purple gradients, gradient text, emoji labels, glows, "New ✨" badges, uppercase tracked labels, pulsing elements, uneven spacing.
- **Scope:** dashboards, app screens, landing pages. Works through spacing → color → icons → copy → type → layout → details → visuals → motion, in that order.
- **Not for:** changing product behavior, charts, or F&O/replay logic — those have strict rules in AGENTS.md.

## 3. `agent-reach` — read-only social/content fetcher (CN-first)
- **When:** user pastes or names a link from Xiaohongshu, Bilibili, Twitter/X, Reddit, YouTube (transcripts), GitHub, V2EX, Xueqiu/stocks, LinkedIn/Boss Zhipin jobs, Instagram, Facebook, Xiaoyuzhou podcasts — AND the built-in browser / web-fetch can't reach it, fails, or misses the body.
- **Won't:** post, comment, like, DM, or sign in. Read-only.
- **Prefer** built-in browser / web-fetch first; use agent-reach only to fill the gap.

## 4. `egm` (elephant-goldfish-model, Google) — structured draft/review loop
- **When:** user says "use EGM" or invokes `/egm` (with optional subcommands like `review` or `draft`). Has `disable-model-invocation: true` so it is user-triggered only — do not auto-invoke.
- **What it does:** phase-based drafting + review workflow. The skill's own files reference `docs/claude.md` in the upstream repo; only the skill folder is in this project, so if a phase asks for that doc, say the full plugin isn't installed and either skip or `/plugin install` upstream.

## 5. `graphify` — persistent knowledge-graph index over code/docs
- **When:** a `graphify-out/` folder exists at the root OR the user asks for architecture / file-relationship questions over the codebase. If `graphify-out/` exists, consult the graph before raw file search.
- **Invoke:** `/graphify` (current dir), `/graphify <path>`, or `/graphify <github-url>`. It needs its CLI to produce the graph — SKILL.md here describes the flow; if the CLI isn't installed, point the user to the upstream repo.

## Project guardrails (do not let any skill override)
- `AGENTS.md` at the repo root plus `src/AGENTS.md` and `supabase/functions/AGENTS.md` are authoritative. Key invariants: no client-written trade prices, no cross-account paper-trade writes, F&O replay stays isolated from live, model settings share `modelPolicy`, Android AGP 9 toolchain is pinned, privileged SECURITY DEFINER functions are service_role only.
- Trading / payments / auth code is high-risk — apply ponytail judgment but never remove guardrails for the sake of "less code".

## Precedence when multiple skills could apply
Ponytail is the default lens for all coding. Unslop is additive for UI polish. Agent-reach, egm, and graphify are user-triggered.

## Sources
- https://github.com/DietrichGebert/ponytail
- https://github.com/heydamir/unslop
- https://github.com/Panniantong/agent-reach
- https://github.com/google/elephant-goldfish-model
- https://github.com/Graphify-Labs/graphify
