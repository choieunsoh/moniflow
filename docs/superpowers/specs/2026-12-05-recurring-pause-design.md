# Recurring rules: pause / resume toggle

## Intent

Let a recurring rule be switched off and back on from /recurring. The case driving it: a monthly
subscription stopped for a while (e.g. Netflix cancelled for a few months), then picked up again.

## Goals

- A per-rule active/inactive toggle on the /recurring list.
- A paused rule posts nothing, and counts toward nothing: not the sweep, not Home/Records upcoming
  bills, not the Budgets fixed-cost ceiling, not the page's `/ month` total.
- Resuming **skips the paused gap** — no back-posting of the months it was off. It starts again at
  its next due date on or after today.
- An installment keeps its numbering across a pause: paused after 4/12, the next post is 5/12.

## Non-goals / anti-goals

- Archive stays as it is (swipe left, hide for good). Pause is a separate, reversible state.
- No scheduled "pause until date". No auto-resume.
- A resume must never double-post a date already posted (pause and resume the same day as a due
  date that already posted).

## Approaches considered

- **A. Reuse `archived` as inactive** — no schema change, but loses "gone for good" vs "off for now".
- **B. New `paused` column** — **chosen** by the user: pause and archive stay distinct states.

## Design (B)

- **Schema:** `paused INTEGER NOT NULL DEFAULT 0` on `recurrences`, in all three places —
  `features/recurring/schema.ts`, `BOOTSTRAP_SQL` in `db/worker.ts`, and a `COLUMN_MIGRATIONS` entry.
- **Reads (consumer safety in one place):** `listRules` — the read the sweep, Home, Records and
  Budgets all use — filters `archived = 0 AND paused = 0`, so every consumer drops paused rules with
  no per-consumer change. The /recurring page gets its own read of all non-archived rules (paused
  included); `listRuleMeta` stays on `archived = 0` so paused rows still get their icon/category.
- **Pause:** sets `paused = 1`. Nothing else changes.
- **Resume:** re-anchors the schedule instead of letting the stale pointer catch up:
  `startDate` = next due date on or after today (strictly after `lastPosted` if that is today or
  later), `startSeq` = current `progress.paid + 1`, `lastPosted = null`, `paused = 0`. Because seq
  derives from the pointer, this keeps installment numbering and skips the gap. A yearly rule keeps
  its renewal month.
- **Page:** Monthly / Yearly sections list active rules only; paused rules sit in their own
  **Paused** section below, rows visually muted. The header `/ month` total sums active rules only.
  Each row carries a checkbox toggle in the `OffBudgetToggle` style (plain `<input type="checkbox">`
  + `withSaveToast`), stopping pointer propagation so a tap on it never opens the editor or swipes.
- **Backup catalog:** `RuleCatalogRow` gains an optional `paused` boolean; written when true, absent =
  active (older files still load). Restoring a paused rule inserts it paused — otherwise a restore
  would silently start charging a subscription the user had stopped.

## Left to the builder

Exact toggle placement within the row, the Paused-section copy, and test layout.
