# Memory — Presentation-only UI redesign + sales serialization fix

Last updated: 2026-11-30

## What was built

**UI redesign (ui-ux-pro-max), presentation only. All uncommitted on branch `local`.**
- `design-system/MASTER.md`: design system and source of truth (tokens, type, spacing, components, a11y rules). Visual reference page: https://claude.ai/artifact/6FPhT8vLX5uLL55oBvb8v9 (private artifact, kept in sync with MASTER.md).
- `app/globals.css`:
  - New light palette (navy primary kept). New tokens `--brand`, `--brand-foreground`, `--info`, and a shadow scale.
  - `--font-sans` fixed to point at Geist (it referred to itself).
  - Dark tokens kept under `.dark`, opt-in.
  - Reduced-motion rule; background gradients removed.
  - Rules in `@layer components`:
    - `[data-slot="table-container"]`: horizontal scroll-shadow cue on every table.
    - `[data-sticky-col]`: pinned first column with opaque row tints.
    - `[data-kpi-tone=...]`: tinted KPI cards at 12% (20% for brand orange), 30% border, `[data-kpi-icon]` tile.
- `components/ui/*`: button (sizes up one step, flat, focus ring with offset, destructive tinted at rest and solid inside `DialogFooter` via `in-data-[slot=dialog-footer]`), input/select (`font-normal`, `bg-card`, 44px on touch), dialog (50% overlay, `dvh` cap, `sm:max-w-md` default), table (muted header, `tabular-nums`, `px-3`), skeleton.
- Shell: `components/layout/app-shell.tsx` (skip link, `main#main`, flat header), `layout/sidebar.tsx` (full-height column, `aria-current`, `sidebar-ring` active bar, mobile horizontal strip; sticky from `lg` only), `loan-notifications.tsx`, `store-switcher.tsx`, `auth/logout-button.tsx`.
- Every feature screen restyled: dashboard, reports, products, sales, returns, loans (outstanding), expenses, invoices (4 lists and tabs), customers/suppliers, users, alerts, stock adjustments, financial statements, product monitor dialog, login, setup-admin, reset-password, verify, and all skeletons. This covered:
  - tables wrapped in `rounded-lg border bg-card shadow-xs` cards
  - status pills (tint + `ring-inset` + icon)
  - right-aligned numbers and monospace SKUs and document numbers
  - labels as `grid gap-1.5 text-sm font-medium`
  - `aria-label` / `sr-only` on icon-only buttons and placeholder-only inputs
  - `inputMode="tel"` on phone fields
  - `role="alert"` / `role="status"` on messages
- Pinned first column (`data-sticky-col`) on the Products, Sales and Loans main tables. On phones the pinned cell also shows the customer name (Sales/Loans).
- KPI cards on the dashboard (`dashboard-stats.tsx`) and reports (`app/(dashboard)/reports/page.tsx`) are tinted by group via `data-kpi-tone`: primary = inventory/activity, success = money in, info = payments, brand = cost of goods, destructive = money out/loss, warning = credit. Profit switches by sign.

**Bug fix (logic, separate from the redesign):** `app/(dashboard)/sales/page.tsx`. `serializeSale` spread `...sale`, which leaked `payments[].receivedBy` (an ObjectId) to a Client Component and crashed `/sales` once any sale had a payment. It now maps `payments` and `deletedBy` to plain values.

## Decisions made
- Redesign rule: only classes, markup, labels, aria/data attributes and tokens change. Never logic, data, role checks, field names or `"use client"`. Logic ideas go on the "suggested logic changes" list for the user to decide. This is also written into CLAUDE.md "UI work rules".
- User approved Option A scope: feature `*-manager.tsx` files, `components/layout`, skeletons, auth pages and `loading.tsx` are in scope (the originally listed `components/tables` and `components/forms` are unused).
- Brand kept: navy `#002050`, orange `#f08010` (non-text only). The generator's slate/green palette was rejected.
- **Light is the default**; dark only via a `.dark` class, which nothing sets yet. Do not switch to `prefers-color-scheme`.
- Contrast-driven token values; do not revert:
  - success `#0d7350`
  - warning `#935600`
  - destructive `#c42121`
  - info `#1c5cab`
  - input border `#7b889b`
  - ring `#c2620a`
  - `--accent` = light navy tint (hover surface), not orange
- Destructive buttons are tinted in table rows (12 call sites) and solid in dialog footers.
- KPI cards: the user wants coloured backgrounds, tinted by meaning, not per-card rainbow.
- Tailwind v4 has no `tailwind.config`; tokens live in `globals.css`. Custom `@layer components` rules lose to utilities, so tinted elements must not also carry `bg-card` / `border-border`.

## Problems solved
- KPI tints at 6% were invisible (card vs page contrast 1.00–1.06). 12% is visible and keeps text ≥4.59:1.
- `max-width` is ignored on `<td>`. The pinned column width cap uses an inner `<div className="w-32 … sm:w-auto">`.
- Line endings: the working copy is CRLF (git autocrlf). Perl/Python edits that insert `\n` must normalise to CRLF. `components/tables/*` and `components/forms/*` were already mixed in HEAD; leave them.
- Contrast checks were done with small Python scripts (WCAG luminance plus `color-mix` simulation). Rerun one if tokens change.

## Session 2026-11-30 (approved logic changes, uncommitted)
- Fixed the 4 react-hooks lint errors (expenses `now` via useState, returns pagination uses safeCurrentPage, product-search-select derives input value, product-monitor-dialog tags results by product object). `app/` + `components/` lint: 0 errors.
- Products table: "Out of stock" red pill at qty <= 0.
- Sidebar: "Menu" + "Admin" sections (Admin = Users, Stock Adjustments, Visual/Financial Reports).
- Customers/Suppliers rows: name is a button (Tab + Enter/Space), aria-pressed.
- New `components/ui/field-error.tsx` (FieldError, RequiredMark). Per-field errors + required * in Expenses, Stock Adjustments, Users, Loans payment, Products (form + Receive), Sales customer name/phone (required only when unpaid), Returns sale select. Pattern: `errorField` state + `showFieldError`; general alert hidden when errorField set. Line-item errors stay general.
- Unused-file deletion NOT done (blocked by permission classifier); user to run it.
- User declined: theme toggle, build investigation. Browser checks skipped. User commits themselves.

## Current state
- All redesign steps (a–g), the pinned columns and scroll cue, tinted KPI cards, and the sales fix are applied. **Nothing is committed.**
- `npx tsc --noEmit` reports 21 errors (pre-existing, mostly in `app/api` and recharts formatter types). They are masked by `typescript.ignoreBuildErrors: true`.
- `node --test tests/` passes 16/16.
- ESLint: 4 pre-existing react-hooks errors (`expenses-manager:106`, `product-monitor-dialog:195`, `product-search-select:56`, `returns-manager:108`).
- `npm run build`: CSS and code compile, then prerender fails with the Next "Expected workStore to be initialized" invariant. This was pre-existing before the redesign; suspected Node v26.13.1 being too new.
- **Never visually verified in a browser.** KPI tints at 12% confirmed visible by the user on 2026-11-30.

## Next session starts with
1. Ask the user whether the KPI card tints are now visible after a hard refresh or dev-server restart. If not, inspect for the `data-kpi-tone` attribute and the `color-mix` rule.
2. Have the user browser-test:
   - the solid-red dialog Delete button (unverified Tailwind `in-data-[…]` variant)
   - the header wrap at 768–1024px
   - the Products/Sales/Loans tables on a phone (pinned column, scroll shadow)
   - row density with the 32px `sm` buttons
3. Do NOT commit: the user commits the redesign themselves. Browser checks 2–5 skipped by user on 2026-11-30.

## Open questions
Suggested logic changes, awaiting the user's decision:
- light/dark theme toggle
- "Admin" heading in the sidebar
- delete unused files: `components/tables/*`, `components/forms/*`, `dashboard/recent-sales`, `dashboard/chart-components`, `ui/data-table`, `navigation/sidebar`, `invoices/invoices-manager`
- per-field form errors and required `*` markers
- "Out of stock" label in the products table (it shows "Low" at qty 0)
- keyboard-selectable customer/supplier rows
- fix the 4 react-hooks lint errors
- investigate the build failure (try Node 22 LTS)

Other open items:
- Optional phone card layout for Products/Sales if the pinned column isn't enough.
- Expenses/Loans summary `StatsCard`s are still neutral (the user only asked for dashboard and reports to be tinted).
- Carried from July and still open: remove `ignoreBuildErrors` and clear the 21 type errors; dashboard "today" returns/payments still use the return date rather than the sale date (only reports were switched).
