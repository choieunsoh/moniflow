# Recurring Pause / Resume Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-rule active/inactive checkbox on /recurring; a paused rule posts and counts nothing, and resuming skips the paused gap.

**Architecture:** New `recurrences.paused` column. `listRules` (shared by sweep, Home, Records, Budgets) filters it out, so every consumer is covered in one place; the page reads through a new `listPageRules`. Resume re-anchors `startDate`/`startSeq`/`lastPosted` via a pure `resumeAnchor` so the stale pointer never back-posts.

**Tech Stack:** TypeScript strict, drizzle-orm (sqlite-proxy), React 19, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-05-recurring-pause-design.md`

## Global Constraints

- Column: `paused INTEGER NOT NULL DEFAULT 0` — in `schema.ts`, `BOOTSTRAP_SQL` (`src/db/worker.ts`) AND `COLUMN_MIGRATIONS`.
- Archive behaviour (swipe left → confirm → hidden) is unchanged.
- Catalog `paused` is optional: written only when true; absent = active; present-but-not-boolean rejects the file.
- Global TS bans: no `any` / `as` / `!` / ts-comments; `for..of`; `type` over `interface`.
- Gates before every commit: `npm run format:files <changed>`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`.
- Commit with repeated `-m`; no `Claude-Session:` / `Co-Authored-By:` trailers.

## Review Focus

1. Pause + resume on the same day a due date already posted → must not post that date twice (Task 1 test `same-day resume`).
2. A paused rule leaking into Home/Records upcoming or the Budgets ceiling → `listRules` test + `runSweep` test (Task 2).
3. An existing OPFS db without the column → `schema-lockstep.test.ts` must stay green (Task 2).
4. An old backup file with no `paused` key still restores, and restores rules active (Task 3).
5. Tapping the checkbox must neither open the editor nor start a swipe (Task 5 test).

---

### Task 1: `resumeAnchor` — pure schedule re-anchor

**Files:**
- Modify: `src/features/recurring/schedule.ts`
- Test: `src/features/recurring/schedule.test.ts`

**Interfaces:**
- Produces: `export function resumeAnchor(rule: Rule, todayIso: string): { startDate: string; startSeq: number; lastPosted: null }`

- [ ] **Step 1: Write failing tests** in a `describe('resumeAnchor')`:
  - `skips the paused gap`: monthly `{day:5, intervalMonths:1, startDate:'2026-07-05', startSeq:1, totalCount:null, lastPosted:'2026-08-05'}`, today `'2026-12-03'` → `{startDate:'2026-12-05', startSeq:3, lastPosted:null}`; and `duePosts({...rule, ...anchor}, '2026-12-05')` equals `[{date:'2026-12-05', seq:3}]`.
  - `same-day resume`: same rule with `lastPosted:'2026-12-05'`, today `'2026-12-05'` → `startDate:'2027-01-05'`.
  - `keeps installment numbering`: `totalCount:12`, `startDate:'2026-01-05'`, `lastPosted:'2026-04-05'` (4 paid), today `'2026-09-10'` → `startSeq:5`, `startDate:'2026-10-05'`; `progressOf({...rule, ...anchor})` equals `{paid:4, total:12, remaining:8}`.
  - `keeps a yearly rule's month`: `{day:18, intervalMonths:12, startDate:'2025-03-18', lastPosted:'2025-03-18', ...}`, today `'2026-12-01'` → `startDate:'2027-03-18'`.
  - `never-posted rule`: `startSeq:4, lastPosted:null, startDate:'2026-05-05'`, today `'2026-12-10'` → `startSeq:4, startDate:'2027-01-05'`.
  - `finished installment stays finished`: 12/12 paid → `duePosts` on the anchored rule over any later today returns `[]`.
- [ ] **Step 2:** `npm test -- src/features/recurring/schedule.test.ts` → FAIL (`resumeAnchor` not exported).
- [ ] **Step 3: Implement.** `startSeq = progressOf(rule).paid + 1`. `startDate = nextOccurrence(rule.day, yearly ? month-of-rule.startDate : null, todayIso, rule.intervalMonths)`; if `rule.lastPosted !== null` and that date `<= lastPosted`, step it forward by `intervalMonths` (reuse `stepYM` + `clampDay`) until it is after `lastPosted`.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `feat(features): add resumeAnchor for re-anchoring a paused rule`

### Task 2: `paused` column + queries + sweep exclusion

**Files:**
- Modify: `src/features/recurring/schema.ts`, `src/db/worker.ts:36-40`, `src/db/column-migrations.ts`, `src/features/recurring/queries.ts`
- Test: `src/features/recurring/queries.test.ts`, `src/features/recurring/sweep.test.ts`, `src/features/recurring/schema.test.ts` (update if it pins the DDL)

**Interfaces:**
- Consumes: `resumeAnchor` (Task 1)
- Produces:
  - `Recurrence` gains `paused: number`
  - `listRules(db)` — now `archived = 0 AND paused = 0` (signature unchanged)
  - `listPageRules(db: Db): Promise<Recurrence[]>` — `archived = 0`, ordered by id
  - `pauseRule(db: Db, id: number): Promise<void>`
  - `resumeRule(db: Db, id: number, todayIso: string): Promise<void>` — no-op for an unknown id; sets `{ paused: 0, ...resumeAnchor(rule, todayIso) }`

- [ ] **Step 1: Write failing tests** in `queries.test.ts`:
  - `pauseRule hides a rule from listRules but not listPageRules`.
  - `resumeRule re-anchors`: add netflix with `lastPosted:'2026-08-05'`, pause, `resumeRule(d, id, '2026-12-03')` → `getRule` matches `{paused:0, startDate:'2026-12-05', startSeq:3, lastPosted:null}`.
  - `listPageRules still hides archived rules`.
  In `sweep.test.ts`: `skips a paused rule` — a due rule, paused → `runSweep` returns 0 and no entries.
- [ ] **Step 2:** `npm test -- src/features/recurring` → FAIL.
- [ ] **Step 3:** Add the column to `schema.ts` (drizzle + `ensureRecurrencesTable` DDL), `BOOTSTRAP_SQL`, and a `COLUMN_MIGRATIONS` entry `{ table:'recurrences', column:'paused', ddl:'ALTER TABLE recurrences ADD COLUMN paused INTEGER NOT NULL DEFAULT 0' }`. Implement the four queries.
- [ ] **Step 4:** `npm test -- src/features/recurring src/db` → PASS (incl. `schema-lockstep.test.ts`).
- [ ] **Step 5: Commit** `feat(features): add paused column and pause/resume queries` (body notes the three schema places).

### Task 3: Catalog backup carries `paused`

**Files:**
- Modify: `src/features/settings/catalog.ts`, `src/features/recurring/queries.ts` (`getRuleCatalog`, `restoreRecurrencesFromCatalog`)
- Test: `src/features/settings/catalog.test.ts`, `src/features/recurring/queries.test.ts`

**Interfaces:**
- Produces: `RuleCatalogRow` gains `paused?: boolean`

- [ ] **Step 1: Write failing tests:**
  - `getRuleCatalog` — a paused rule's row has `paused: true`; an active rule's row has no `paused` key (`not.toHaveProperty('paused')`).
  - `restoreRecurrencesFromCatalog` — a row with `paused: true` inserts `paused: 1`; a row without the key inserts `paused: 0`.
  - `catalog.test.ts` — a rule row with `paused: 'yes'` makes the parse return `null`; a row without `paused` still parses.
- [ ] **Step 2:** `npm test -- src/features/settings/catalog.test.ts src/features/recurring/queries.test.ts` → FAIL.
- [ ] **Step 3:** Add the optional field and the `isRuleRow` guard `(!('paused' in v) || typeof v.paused === 'boolean')`; select `paused` in `getRuleCatalog` and spread `paused: true` only when set; pass `paused: row.paused ? 1 : 0` on insert.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `feat(features): carry paused rules through the catalog backup`

### Task 4: Action + page hook

**Files:**
- Modify: `src/features/recurring/actions.ts`, `src/features/recurring/use-recurring.ts`
- Test: `src/features/recurring/actions.test.ts`, `src/features/recurring/use-recurring.test.ts`

**Interfaces:**
- Consumes: `pauseRule`, `resumeRule`, `listPageRules` (Task 2)
- Produces: `setRulePausedAction(id: number, paused: boolean): Promise<void>` — calls `pauseRule` or `resumeRule(db, id, todayIso())`, then `bumpDataVersion()`. `useRecurring()` return shape unchanged; `rules` now includes paused rules (`rule.paused === 1`), `monthlyTotal` sums non-paused only.

- [ ] **Step 1: Write failing tests:** `actions.test.ts` — pausing then resuming via the action flips `paused` and bumps the data version (follow the file's existing mocking of `@db/browser` / `todayIso`). `use-recurring.test.ts` — `lists a paused rule but leaves it out of monthlyTotal`: rent ฿15,000 active + a ฿500 rule paused → `rules` length 2, `monthlyTotal` 15000.
- [ ] **Step 2:** `npm test -- src/features/recurring/actions.test.ts src/features/recurring/use-recurring.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `feat(features): add setRulePausedAction and list paused rules on the page`

### Task 5: UI — Paused section + row checkbox

**Files:**
- Modify: `src/features/recurring/ui/RecurringList.tsx`, `src/features/recurring/ui/RuleRow.tsx`
- Create test: `src/features/recurring/ui/RecurringList.test.tsx` (mock `next/navigation` and `../actions` the way `SwipeRow.test.tsx` does)

**Interfaces:**
- Consumes: `setRulePausedAction` (Task 4), `RuleView.paused`

Decisions: Monthly/Yearly sections hold active rules only. A third section `{ key:'paused', label:'Paused' }` lists paused rules with its count and **no total** (mixed cadences, and it costs nothing). Header count `N rules` counts active rules. Each row gets a checkbox (checked = active) in `OffBudgetToggle`'s style, `aria-label={`Active: ${rule.name}`}`, toast `'Rule paused'` / `'Rule resumed'` via `withSaveToast`; its wrapper stops `pointerdown` propagation so the row's gesture never starts. A paused row's content renders muted (`--color-muted` / reduced opacity). Footer hint becomes `Tap a rule to edit · untick to pause · swipe left to archive`.

- [ ] **Step 1: Write failing tests:**
  - `puts a paused rule under Paused`: one active + one paused rule → a `Paused` heading exists, the paused rule's name sits inside that `<details>`, and the header reads `1 rule`.
  - `unticking calls setRulePausedAction(id, true) and does not navigate`: `fireEvent.pointerDown` + `pointerUp` + `click` on the checkbox → action called with `(id, true)`, `push` not called.
  - `ticking a paused rule resumes it`: → `(id, false)`.
- [ ] **Step 2:** `npm test -- src/features/recurring/ui/RecurringList.test.tsx` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** same command → PASS, then all gates.
- [ ] **Step 5: Browser verify** at 412px on `127.0.0.1:4010/recurring` with a throwaway ฿1 rule you create (the dev ledger is real): untick → moves to Paused, total drops; tick → back, no back-posted entries in /records; tapping the checkbox never opens the editor; swipe-archive still works. Delete the ฿1 rule's posts afterward.
- [ ] **Step 6: Commit** `feat(features): pause/resume toggle on the recurring page`
