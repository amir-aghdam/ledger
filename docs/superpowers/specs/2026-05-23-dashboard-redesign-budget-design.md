# Dashboard Redesign + Monthly Spending Target — Design

**Date:** 2026-05-23
**Status:** Approved for planning
**Builds on:** `2026-05-23-dashboard-frontend-v1-design.md` (the React/Vite dashboard with Overview/Spending/Cards tabs and `/summary`, `/utilization` endpoints).

## Goal

Two things: (1) a visual overhaul of the dashboard into a polished **dark, modern
fintech** aesthetic, and (2) a **per-month spending target** feature that shows how
much budget is left this month via a progress ring with green→amber→red color cues.

## Locked Decisions

| Decision | Choice |
|----------|--------|
| Aesthetic | Dark modern fintech (charcoal base, emerald/rose semantics, gradient accents, glassy cards, bold tabular numbers) |
| Target behavior | Progress ring + prominent "$X left", color shifts green→amber→red |
| Target scope | Per-month (`YYYY-MM`), each month independently settable |
| Spent-so-far source | Existing `/summary.spending` (no new server aggregation) |
| Budget location | Overview tab (primary screen) |
| Styling approach | Real design system: `theme.css` tokens + class-based component styles, replacing inline styles |

## Part A — Visual System

### `frontend/src/styles/theme.css` (new) — design tokens
CSS custom properties on `:root`:
- **Palette:** `--bg:#0e1116` (app base), `--surface:#171b22` (cards), `--surface-2:#1e242d` (elevated), `--border:#2a313c`, `--text:#e6e9ef`, `--text-dim:#8b95a5`.
- **Semantics:** `--pos:#34d399` (emerald — income/under-budget), `--neg:#fb7185` (rose — spending/over-budget), `--warn:#fbbf24` (amber — near limit), `--accent:#8b5cf6` / `--accent-2:#22d3ee` (violet→cyan gradient for highlights).
- **Scale:** spacing (`--s1`..`--s6`), radii (`--r-sm:8px`, `--r:14px`, `--r-lg:20px`), shadows (`--shadow`, `--glow`), font stack (Inter / system).
- A small global reset + `body` background, `font-variant-numeric: tabular-nums` on numeric elements.

### Component restyle (class-based, dark theme)
- **App shell:** dark background, centered max-width column, gradient page title.
- **Tab nav:** segmented pill control (active pill has accent gradient + glow).
- **Cards:** `--surface` fill, `--border` hairline, `--shadow`, rounded `--r-lg`, hover lift transition.
- **StatCard:** large bold value, dim label, semantic accent color.
- **CategoryChart (donut):** dark palette, transparent background, center total label, themed tooltip/legend.
- **CategoryBars:** gradient fills (accent), track on `--surface-2`.
- **AccountNets / TransactionFeed:** hairline dividers, hover row highlight, pos/neg colors.
- **UtilizationCard / overall:** ring or bar with green→amber→red, glassy card.
- **Error banner:** rose-tinted glass, dismissible.
- **Chart.js dark defaults:** registered once (grid `--border`, ticks `--text-dim`, tooltip dark).

No new dependencies — pure CSS + existing Chart.js.

## Part B — Monthly Spending Target

### Backend

**New table (added to `src/db.js` migrate()):**
```
spending_targets
  id INTEGER PK
  month TEXT UNIQUE NOT NULL        -- 'YYYY-MM'
  target_amount TEXT NOT NULL        -- stored as string, like amounts
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
```

**New db queries:**
- `getTarget(month)` → row or undefined.
- `setTarget({ month, amount })` → upsert on `month`.

**New endpoints (`src/server.js`, behind `requireSecret`):**
- `GET /target?month=YYYY-MM` → `{ month, target }` where `target` is a number or
  `null` if unset. Validates `month` format (400 otherwise).
- `POST /target` body `{ month, amount }` → validates `month` is `YYYY-MM` and
  `amount` is numeric > 0 (400 otherwise); upserts; returns `{ month, target }`.

### Pure helper — `frontend/src/lib/budget.js`
```
budgetStatus(spending, target) -> {
  hasTarget: boolean,
  spent: number,
  target: number|null,
  remaining: number|null,   // target - spending (can be negative)
  pct: number|null,         // spending/target * 100 (can exceed 100)
  state: 'none'|'under'|'near'|'over',  // none=no target, near=>=75%&<100, over=>100
}
```
Thresholds: `under` < 75%, `near` 75–100%, `over` > 100%. Drives ring color
(emerald / amber / rose). Unit-tested: no-target, under, near, exactly-at, over.

### Frontend components
- **`BudgetRing.jsx`** (new): given `budgetStatus`, renders a Chart.js doughnut
  (or SVG arc) filled to `min(pct,100)%` with the state color, and the center shows
  **"$X left"** (or **"$X over"** in rose when `state==='over'`), plus a small
  "of $TARGET" subline. If `state==='none'`, renders the `TargetEditor` prompt instead.
- **`TargetEditor.jsx`** (new): an input + Save; calls `POST /target`; shown when no
  target is set, or behind an "Edit" affordance when one is. On save, triggers a
  target refetch in the parent.
- **`OverviewTab.jsx`** (modified): adds the BudgetRing beside/below the Net figure,
  using the selected month's `summary.spending` + the fetched target.

### Data flow
Overview, for the selected month, fetches `/summary` (existing) and `/target?month=`
in parallel. `budgetStatus(summary.spending, target)` computes ring data. Month
switching reloads both. Saving a target via TargetEditor refetches `/target`.

### `api.js` additions
- `getTarget(month)` → `GET /target?month=`
- `saveTarget(month, amount)` → `POST /target`

## Error Handling
- No target for the month → BudgetRing shows the "Set a monthly target" CTA (not an error).
- Invalid target on save (non-numeric, ≤ 0) → backend 400; inline message in TargetEditor.
- `/target` fetch fails → Overview still renders net/income/spending; budget area shows a soft inline error, not a full-page failure.
- Target set but `spending` is 0 (empty month) → ring at 0%, full target "left".

## Testing
- **Backend:** db smoke test for target upsert/get with per-month isolation (two
  months, distinct targets); endpoint validation (`POST /target` rejects non-numeric
  and ≤ 0 with 400; `GET /target` rejects bad month format).
- **Pure helper:** `budget.test.js` covers `budgetStatus` for none/under/near/at/over.
- **Existing suite:** all 20 current tests must still pass.
- **Frontend visual:** manual check (dark theme renders, ring color thresholds,
  target set/edit, month switch reloads target).

## iOS-Readiness (carried constraint)
Consistent with the prior spec: target persistence and validation live server-side
(`/target` endpoints + `spending_targets` table); the `budgetStatus` math is a tiny
pure function a Swift client can trivially reimplement, but the *source of truth*
(target value, spending) is the API. The visual layer is web-specific (CSS) and does
not affect the API contract a future iOS app would consume.

## Out of Scope (v2+)
- Per-category budgets/targets (this is a single overall monthly target).
- Alerts/notifications when crossing the target (visual color cue only).
- Pace-aware projections ("on track to spend $X") — considered and deferred.
- Editing/clearing a target to null via UI (set/overwrite only; clearing is v2).
- The SwiftUI iOS app; Fly.io deploy.
