# Evidence-first writing quality — 27 October 2026

## Scope and audit

The uploaded brief is implemented in the existing seven server generation paths: `ai-analysis`, `ai-explanation`, `algo-bot`, `explain-chart`, `explain-trade`, `compare-charts`, and `nl-to-strategy`. Shared instructions live in `_shared/ai/writingQuality.ts`; purpose-specific rules are separate from the shared block. Both evidence and editorial checks are requested within the existing model call, not as a second paid call. Strategy editing applies to name/description, not executable fields.

Actual generation uses direct Chat Completions requests, not the unused `_shared/ai/aiClient.ts` factory. No models, endpoints, timers, retries, output budgets, streaming settings, account permissions, credit costs, schemas or UI were changed. Additional prompt tokens may marginally affect gateway usage; no claim of identical token costs is made.

The live non-secret model settings read during this audit select `google/gemini-3-flash-preview` for analysis, chart explanations and both Bot modes. Other generation functions retain their repository defaults. The explanation layer retains `google/gemini-2.5-flash`; an authenticated model catalog confirmed it is listed, deprecated, and zero-retention on Chat Completions. It was not silently upgraded during this writing-only change.

Live schema inspection confirmed `ai_insights_cache.result` is JSONB and strategy definitions have description text plus a JSONB definition. Bot history is per-account local storage; insight outputs use frontend caches and the existing server cache. Existing cached text is not rewritten or invalidated. Frontend deterministic commentary also contributes to visible insights, so not every visible sentence is controlled by these prompts.

Report JSON renders through `AlgoReportRenderer` with Markdown fallback; Bot responses stream. Backtest CSV export exports trade data, not an academic manuscript. No dedicated bibliography/citation-verification, manuscript editor, report-PDF export or academic publishing pipeline exists in these app paths. Static SEO/email copy is not model-generated and was left unchanged. The previously created research manuscript was not edited by this app change.

## Optional review helper

`_shared/ai/editorialReview.ts` offers a pure, optional `reviewRevision(original, revised, { spans })` helper. It flags missing source-validated exact spans, removed numbered citations and a few concrete formulaic phrases. It never rewrites text, contacts a model or claims citation-support verification. Proposed revisions for evidence restoration contain the original span; style flags give removal guidance rather than inventing replacement prose.

This helper is available to code callers and tests; it is not a new in-app review screen or an automatic output filter. No additional model-based review was added. Changed passages always require human meaning review even when protected spans survive. Exact-span checks cannot prove semantic equivalence, detect every new unsupported claim, or validate citation-to-claim associations. A human must provide the evidence manifest and review sources.

## Verification

- Seven functions successfully deployed with shared instructions.
- Eight deterministic tests initially passed for numbered citations, negative values, currency units, equations, quotations, qualifications, invalid evidence manifests, formatting and prompt composition. Three additional workflow/parser tests cover generation integration and existing report parsing.
- Seven small live gateway samples returned HTTP 200. The samples preserved 42.8%, 295, 690 and [12]; the strategy sample retained threshold 30. These used simplified fixture prompts plus shared rules, not each function's complete production schema. Several samples returned a root array despite the simplified request asking for an object; the fixture evidence check is not a schema-validity guarantee or a claim that production parsing was verified for all seven functions.
- One authenticated end-to-end Algo Bot request was sent through the existing UI. The displayed reply preserved 42.8%, 295, 690, [12] and the missing-equity-snapshot limitation. The existing classifier selected analysis and charged the existing two credits; no additional review call occurred. The rendered reply was inspected in a browser screenshot.
- Preview compilation log remained clean. No manual web/native builds were run; the preview harness handles compilation.

## Limits and remaining review

No universal quality or meaning-preservation guarantee follows from prompt instructions or one example. All seven complete production workflows, paid tiers, other languages, source-backed citation review and physical-device behavior are not individually verified in this task. Existing report/forensic JSON-versus-Markdown instruction conflicts and numeric postprocessing/safety sanitization were deliberately left untouched; these can still affect output. Missing evidence now explicitly takes precedence over requests to fill detail/list quotas, but schema/safety requirements still apply. No AI-detection score, authorship judgment or detector-evasion promise is made.