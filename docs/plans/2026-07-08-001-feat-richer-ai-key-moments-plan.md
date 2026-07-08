---
title: "feat: Richer AI key-moment commentary"
date: 2026-07-08
type: feat
status: active
branch: feature/richer-ai-commentary
origin: docs/planning/learning-and-feedback-enhancements.md
---

# feat: Richer AI key-moment commentary

## Summary

Surface engine key moments on the review overview, then add an on-demand flow that (1) gathers **MultiPV alternatives** at each moment FEN in the browser, and (2) asks the LLM for **concise, structured coaching** — why the played move failed, which other engine options existed, and the purpose of those options — then persists the result on `game_reviews`.

## Problem Frame

Engine analysis already persists templated `keyMoments` strings (blunder / mistake / inaccuracy with “best was …”), but the review UI barely shows them and there is no teaching narrative beyond the optional full-game `aiSummary`. Players need a scannable list plus short coach feedback that answers three questions per moment:

1. **Why** this was a key moment (e. further blunder / mistake / inaccuracy with a clear explanation)
2. **Other options** the engine preferred at that position (not invented lines)
3. **Context / purpose** of those options (e.g. opening the centre, attacking the queen, forking queen and knight, leaving the queen undefended)

Product direction comes from `docs/planning/learning-and-feedback-enhancements.md` (§1). Standalone mid-review “explain this position” and live MultiPV hint rationale remain deferred; this plan reuses MultiPV only as **grounding input** for key-moment coaching.

## Requirements

- R1. Review overview shows a **Key moments** list when `review.keyMoments` is non-empty (engine template text visible without AI).
- R2. Each listed moment supports navigation into mid-review at the corresponding ply when `moveNumber` can be resolved from stored analysis data.
- R3. Authenticated game owner can **Generate coaching notes** (and regenerate) for all key moments in one action when AI Gateway is configured.
- R4. Each coaching note is **structured and concise**, covering exactly:
  - **Why** — severity + short explanation of what went wrong with the played move
  - **Alternatives** — other options grounded in supplied MultiPV / best-move engine data (SAN + eval), never invented moves
  - **Purpose** — brief tactical/strategic intent for each alternative (and, when useful, what the played move failed to do / left hanging)
- R5. Notes persist on `game_reviews` (not ephemeral client state), with claim/lock + cooldown analogous to `aiSummary`.
- R6. UI degrades clearly when there are no key moments, when analysis is missing, when MultiPV gather fails for a ply, or when generation fails / AI is unavailable.
- R7. Re-running engine analysis that replaces `keyMoments` invalidates or clears stale AI coaching so copy cannot outlive its facts.
- R8. LLM must treat engine lines + annotations as authoritative; thematic labels (fork, pin, hanging piece, open centre, …) may only describe positions/lines consistent with the supplied FENs / PVs.

## Scope Boundaries

**In scope**

- Key moments list UX on review overview
- Client MultiPV gather at each key-moment `fenBefore` (reuse second Stockfish worker / `getTopEngineLines`)
- Structured grounding DTO + prompt + provider for key-moment coaching
- Convex action + schema fields + claim/patch internals
- Conciseness constraints (structured fields + hard caps)
- Unit tests for DTO/provider/prompt and ply/nav helpers

**Out of scope / deferred**

- On-demand “explain this position” as a separate mid-review product surface
- Live-game hint MultiPV + LLM rationale
- Auto-generate on analysis complete (stay on-demand)
- Account-wide AI quotas / paid tiers
- Changing rule-based moment generation thresholds
- Persisting MultiPV lines long-term in Convex (gather is ephemeral for the generate call)

### Deferred to Follow-Up Work

- Severity filter / “Detailed explanations” toggle (blunders-only)
- Per-moment regenerate instead of batch-only
- Surfacing `suggestions` list in the same card pattern
- Server-side engine farm (client Stockfish remains default)

## Key Technical Decisions

| Decision                        | Choice                                                                                                                                                                          | Rationale                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| KTD1. Persistence shape         | Structured array `keyMomentCoachings?: { why: string; alternatives: { moveSan: string; purpose: string }[] }[]` index-aligned with `keyMoments`, plus meta + claim fields       | Matches R4 UI; avoids stuffing three concepts into one free-form essay; easier caps per field                                  |
| KTD2. Generation unit           | **Batch** one LLM call for all key moments (≤20) after client attach MultiPV                                                                                                    | Fewer Gateway round-trips; one claim lock                                                                                      |
| KTD3. Conciseness               | Per moment: `why` ≤ ~220 chars (1–2 sentences); ≤3 alternatives; each `purpose` ≤ ~120 chars; reject over-cap server-side; modest `maxOutputTokens` (~1.2–1.6k for batch)       | User wants rich _structure_, not long essays; storage stays bounded                                                            |
| KTD4. Structured model output   | Zod/JSON schema matching KTD1 (`coachings[]` length === moments length)                                                                                                         | Deterministic patch + enforces outline                                                                                         |
| KTD5. Ply navigation            | Parse `Move N:` from templates **and** match `moveAnnotations` when available                                                                                                   | Templates already include move numbers                                                                                         |
| KTD6. Stale AI after re-analyze | On review save that replaces `keyMoments`, clear coaching + meta + claim                                                                                                        | Expansions are grounded on the moment set                                                                                      |
| KTD7. Model / env               | Gateway; optional `AI_KEY_MOMENTS_MODEL` → fall back to summary model / mini                                                                                                    | Same ops path                                                                                                                  |
| KTD8. Concurrency               | Separate claim fields from `aiSummary*`                                                                                                                                         | Independent AI features                                                                                                        |
| KTD9. Where MultiPV comes from  | **Client gather** before action: for each moment, `getTopEngineLines` on `fenBefore` (multipv≈3, bounded depth), map UCI→SAN, pass lines into action args / DTO                 | Convex has no Stockfish today; inventing “other options” would violate engine truth; review UI already has MultiPV worker path |
| KTD10. Grounding vs themes      | Engine supplies moves + evals; LLM only narrates **why played move failed** and **purpose of listed alternatives**, using FEN/PV context — may not add unlisted candidate moves | Allows fork/centre/attack language without inventing tactics unsupported by PV                                                 |

## High-Level Technical Design

```mermaid
sequenceDiagram
  participant UI as ReviewOverview
  participant SF as Client Stockfish MultiPV
  participant Act as ai_key_moments.generate
  participant Claim as reviews.claimKeyMomentCoachings
  participant LLM as Gateway structured generate
  participant Patch as reviews.patchKeyMomentCoachings

  UI->>UI: resolve moments → moveNumber + fenBefore
  UI->>SF: MultiPV per fenBefore (≤3 lines)
  SF-->>UI: EngineLine[] (+ SAN)
  UI->>Act: generate(gameId, momentsGrounding[], regenerate?)
  Act->>Act: load owned game + review; validate indices
  Act->>Claim: claim lock
  Act->>LLM: coachings[{why, alternatives[{moveSan, purpose}]}]
  Act->>Patch: persist coachings + meta
  Act-->>UI: generated | unchanged
  UI->>UI: list moments + Why / Alternatives + purpose
```

**Per-moment grounding (directional):** template string; classification; played SAN; `fenBefore`; eval before/after if present; MultiPV lines `{ rank, moveSan, eval, pvSanPreview? }` excluding or clearly marking the played move when it appears.

## Implementation Units

### U1. Schema + validators for stored coachings

**Goal:** Persist structured per-moment coaching with meta and concurrency locks.

**Requirements:** R5, R7

**Dependencies:** none

**Files:**

- `apps/web/convex/schema.ts`
- `apps/web/convex/lib/review_validators.ts`
- `apps/web/convex/lib/save_review_internal.ts` (clear coachings when key moments replaced)
- `apps/web/convex/reviews.ts` (claim / release / patch internals)

**Approach:**

- Add optional `keyMomentCoachings` (array of `{ why, alternatives: [{ moveSan, purpose }] }`), `keyMomentCoachingsMeta`, generation claim/timestamp fields
- Cap with `MAX_KEY_MOMENTS`; field-level max lengths per KTD3; alternatives max 3
- Patch requires claim match; array length must equal `keyMoments.length`
- Clear coaching fields whenever save replaces `keyMoments`

**Test scenarios:**

- Happy path: patch with matching claim and equal-length arrays succeeds
- Error: mismatched claim rejected
- Error: over-max `why` / `purpose` rejected
- Integration: save new review clears prior coachings

**Verification:** Type-check / Convex validators accept new fields; existing reviews without fields still load.

---

### U2. MultiPV grounding helper (client)

**Goal:** Given key moments + moves, resolve `fenBefore` and collect top engine lines for the LLM DTO.

**Requirements:** R4, R6, R8

**Dependencies:** none

**Files:**

- `apps/web/lib/key-moment-grounding.ts` (+ tests for nav / fen resolve / line→SAN mapping)
- Reuse `packages/chess` `getTopEngineLines` via existing `useStockfish` / analysis worker patterns
- Possibly small helper in `apps/web/lib/engine-lines-display.ts` for SAN conversion already used by the panel

**Approach:**

- Parse move numbers from templates; load `fenBefore` from `moves`
- For each moment, run MultiPV (depth capped, e.g. 10–12, multipv 3); abort/skip with empty `alternatives` on timeout so batch can continue
- Do **not** persist lines; only pass into the generate action

**Execution note:** Unit-test FEN/move resolution without a real worker; MultiPV I/O mocked.

**Test scenarios:**

- Happy path: “Move 12: …” → fen from moves[11]
- Edge: unparseable moment → grounding row without lines; UI still listable
- Error/mock: worker failure → moment flagged skippedAlternatives; action can still narrate **why** from annotations alone (no invented other moves)

**Verification:** Helper tests pass; manual smoke on review with analysis worker ready.

---

### U3. AI DTO, prompt, provider (structured coaching)

**Goal:** Grounded pipeline that emits Why / Alternatives / Purpose only from supplied facts and engine lines.

**Requirements:** R3, R4, R8

**Dependencies:** U2 shapes (DTO fields)

**Files:**

- `apps/web/lib/ai/config.ts` (token/cooldown/lock constants for key moments)
- `apps/web/lib/ai/schemas/key-moment-coachings-input.ts` (+ tests)
- `apps/web/lib/ai/prompts/key-moment-coachings.ts` (+ prompt version)
- `apps/web/lib/ai/providers/key-moment-coachings.ts` (+ tests)
- Mirror `apps/web/lib/ai/**` game-summary modules

**Approach:**

- Zod input: ordered moments with template, classification, played SAN, fen, evals, `engineLines[]`
- System prompt: cover Why + Alternatives + Purpose; purpose examples are _style_ (“fork”, “open centre”, “hanging queen”) but moves must come from `engineLines` / annotation best move only
- Output schema matches KTD1; fail closed on length / count mismatch
- If a moment has zero engine lines, allow `alternatives: []` and still produce `why` from classification + bestMoveSan

**Execution note:** Implement schema parsing and prompt builders test-first.

**Test scenarios:**

- Happy path: N grounded moments → N coachings; alternatives only cite supplied SANs
- Edge: empty engineLines → why present, alternatives empty
- Error: model invents a moveSan not in input → validation rejects (post-filter or Zod refine)
- Error: wrong coaching count → provider error
- Prompt asserts three-part outline + fact-only rules

**Verification:** Unit tests pass with mocked `generateText`.

---

### U4. Convex action `ai_key_moments.generate`

**Goal:** Authenticated on-demand generate/regenerate with claim lock and cooldown; accepts client grounding payload.

**Requirements:** R3, R5, R6, R8

**Dependencies:** U1, U3

**Files:**

- `apps/web/convex/ai_key_moments.ts` (`"use node"`, `authedAction`)
- Claim/patch helpers from U1
- Ops docs for optional `AI_KEY_MOMENTS_MODEL` if touched

**Approach:**

- Args: `gameId`, `regenerate?`, `grounding` (validated: indices must cover `keyMoments` 1:1, FENs owned via moves)
- Mirror `ai_game_summary`: unchanged if coachings exist and `!regenerate`; claim → generate → patch; release on error
- Re-validate ownership and that moment templates still match review (reject stale client payload after re-analyze)

**Test scenarios:**

- Happy path: generated + patch
- Unchanged when coachings present and regenerate false
- Error: no review / empty key moments / grounding length mismatch
- Error: cooldown / concurrent claim

**Verification:** Manual smoke with Gateway key + client gather; otherwise helper tests + type-check.

---

### U5. Key moments list UX (+ coaching sections)

**Goal:** Visible Key Moments card; render Why / Alternatives / Purpose when coaching exists; wire gather → generate.

**Requirements:** R1, R2, R3, R4, R6

**Dependencies:** U1–U4

**Files:**

- `apps/web/components/review/review-key-moments.tsx` (preferred) + wire from `review-overview.tsx`
- `apps/web/app/(main)/game/[gameId]/review/review-page-client.tsx`
- `apps/web/lib/copy/review.ts`
- `apps/web/lib/key-moment-nav.ts` (+ tests) if not folded into U2

**Approach:**

- Card placement near coach summary / AI summary
- Row: severity glyph + template; if coaching: **Why**, then list alternatives as `moveSan — purpose`
- Generate triggers MultiPV gather (progress) then action; Regenerate same path
- Empty: hide card if no moments

**Test scenarios:**

- Happy path: templates render; coachings show Why + purpose lines
- Nav: seek to ply
- Edge: coaching with empty alternatives still shows Why
- Pending states for gather vs generate

**Verification:** Manual overview on an analyzed game with MultipV worker; confirm no invented SANs in UI vs grounding.

---

### U6. Docs + feature-status alignment

**Goal:** Keep planning/status docs honest about shipped vs deferred.

**Requirements:** (documentation)

**Dependencies:** U5

**Files:**

- `docs/implementation/feature-status.md`
- `docs/planning/learning-and-feedback-enhancements.md` (mark §1 partially shipped)
- `README.md` roadmap line if needed

**Approach:** Short status bullets.

**Test expectation:** none — docs only

**Verification:** `pnpm lint:md` when markdown changes.

## Risks & Dependencies

| Risk                                     | Mitigation                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| LLM invents “other options”              | Pass MultiPV; post-validate `moveSan ∈ supplied lines ∪ annotation.bestMoveSan`                             |
| Themes hallucinate tactics not in the PV | Prompt: only describe ideas consistent with listed moves + FEN; prefer conservative language when uncertain |
| Concise vs rich conflict                 | Structured fields + hard caps, not free-form essays                                                         |
| Client MultiPV slow for 20 moments       | Cap depth; sequential or small concurrency; skip timeouts; show gather progress                             |
| Index misalignment / stale grounding     | Clear coachings on analysis save; action rejects mismatched templates                                       |
| Duplicate narrative vs full AI summary   | Key moments = local Why/Options/Purpose; summary = whole-game arc                                           |

**Dependencies:** Review analysis (`keyMoments`); client Stockfish MultiPV path; `AI_GATEWAY_API_KEY` on Convex.

## Open Questions (deferred to implementation)

- Soft vs hard reject when a field slightly exceeds max length
- Exact MultiPV depth / concurrency for gather
- Generate button only on Key Moments card (recommended)

## Success Criteria

- Analyzed games show a Key Moments list without requiring AI
- Generated notes include Why + Alternatives + Purpose where MultiPV succeeded
- Alternative SANs always match engine-supplied lines (or annotation best move)
- Re-analysis clears coachings; regenerate works after cooldown

## Sources & Research

- Origin / backlog: `docs/planning/learning-and-feedback-enhancements.md`
- Patterns: `apps/web/convex/ai_game_summary.ts`, `apps/web/lib/ai/**`, `apps/web/components/chess/engine-lines-panel.tsx`, `packages/chess` MultiPV helpers
- Moment generation: `apps/web/lib/run-game-analysis/run-analysis.ts`
- Status: `docs/implementation/feature-status.md`
