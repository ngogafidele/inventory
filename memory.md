# Memory — Loans fixes, customer payments, dark sidebar, docs refresh

Last updated: 2026-12-06

Everything below is **uncommitted** on branch `local` (the user commits
themselves; never run git commit). Never run against a real MongoDB or checked
in a browser.

## What was built

**Loan bug fixes (logic, approved by user)**
- `app/api/sales/[id]/route.ts` (PUT): when an edit moves a loan from unpaid
  to paid, the remainder is pushed as a dated payment ("Loan settled"), so it
  reaches Cash & Bank and leaves Accounts Receivable. Only on that transition
  (`statusAtRead === "unpaid"`). Inside the transaction it re-reads the sale and
  refuses the edit if `payments` length or `paymentStatus` changed since read.
- `app/api/sales/[id]/payments/route.ts`: optimistic guard. The write filters on
  the payments count (`$size`, or `payments.0` missing) and the stored
  `remainingBalance`; mismatch → 409 "refresh and try again".
- `app/api/sales/[id]/restore/route.ts`: calls `reconcileLoanAfterReturn` after
  restoring (returns were hard-deleted on delete, so balance = total − payments).
- `lib/db/loan-reconciliation.ts`: when a loan reopens without `outstanding`,
  rebuild it from `sale.customer`, else the invoice's customer, else
  `Unknown customer (sale <last6>)` (never a shared placeholder). No due date.

**Customer payment (one payment across many loans) — new feature**
- `lib/utils/loan-allocation.ts`: shared pure logic — `sortLoansOldestFirst`
  (due date asc, undated last, then createdAt, then id), `allocateOldestFirst`,
  `totalOwed`, `customerKey` (trimmed lowercase name + trimmed phone).
- `app/api/loans/customer-payments/route.ts` (POST, any logged-in user): loads
  all open loans of the store in a transaction, filters by `customerKey`,
  requires `saleIds` + `expectedTotal` to match the preview (else 409), refuses
  amount > owed or ≤ 0 after rounding, writes each share with the same guard as
  single payments, marks settled invoices paid.
- `lib/db/models/Sale.ts`: `batchId` (string) on loan payments; shares note
  "Part of X paid over N sales".
- `components/outstanding/customer-search-select.tsx`: combobox (name or phone,
  ignores case/spaces/dashes, arrow keys/Enter/Escape, ARIA combobox).
- `components/outstanding/outstanding-manager.tsx`: "Customer payment" button +
  dialog with live split preview; restore handler uses server balances and drops
  a loan restored as paid.
- `tests/loan-allocation.test.mjs` (6 tests).

**Dark sidebar (presentation only)**
- `app/globals.css` light `:root`: `--sidebar: var(--primary)` (button navy),
  `--sidebar-ring`/`--sidebar-primary: var(--brand)` (#f08010), accent
  `#123a78`, border `#1d3f73`, new token `--sidebar-muted-foreground: #b4c0d4`
  (also added to `.dark` and `@theme`).
- `components/layout/sidebar.tsx`: uses `sidebar-*` text tokens + `scheme-dark`.
- `design-system/MASTER.md` Sidebar section has the token table.

**Docs**: `DOCUMENT.md` and `README.md` fully refreshed and verified against
code (roles, step-up auth, receipts, delivery notes, financial statements,
customers/suppliers, alerts, users, documents table, persistence, directories).

## Decisions made
- Customer payment: oldest due date first; overpayment refused (no customer
  credit ledger exists); counts all of the customer's active loans regardless of
  page filters; each share stored as an ordinary payment so reports need no change.
- A customer is identified only by name + phone text (no customer entity).
- Sidebar background = the primary-button navy. User tried near-black `#0a1220`
  and rejected it; also wants only colours already on the site.
- Deleting a loan still hard-deletes its returns (kept; changing it touches every
  report). Restored loans recompute balance without them.
- Unused `PATCH /api/sales/[id]` (settle) left as is; it has the same
  concurrency gap as the old payments route but nothing calls it.

## Problems solved
- Code review (`/code-review`) found 6 issues in this session's work; all fixed:
  edit settling an already-paid loan created cash "today"; edit/payment race
  double-counted; server vs client customer grouping mismatch (old phones with
  stray spaces → permanent 409); shared "Unknown customer" merging; restored
  loan shown though paid; amount rounding to 0 reported success.
- Earliest sales code didn't trim phones, so match customers with `customerKey`
  in JS, not a Mongo equality/regex.
- Managers differ from staff only by editing invoices/proformas/delivery notes
  (UI `canManageInvoices`; the API itself allows any user).

## Current state
- `npx tsc --noEmit`: 21 errors, all pre-existing (masked by
  `ignoreBuildErrors`). ESLint: 0 errors. `node --test tests/`: 33/33 pass.
- `npm run build` still fails at prerender ("workStore" invariant), pre-existing,
  suspected Node v26.13.1.
- Nothing browser-tested: customer payment dialog, combobox inside the dialog
  (dropdown is absolute inside a scrolling dialog), dark sidebar.

## Next session starts with
1. Ask the user whether they browser-tested the customer payment dialog and the
   dark sidebar; fix anything they report.
2. Offer the read-only script listing loans already marked Paid via Edit before
   2026-12-06 (they have `wasLoan: true`, `paymentStatus: "paid"`, and
   `amountPaid` > sum of `payments[]`). Those are missing from Cash & Bank and
   stuck in Accounts Receivable. User has not answered yet.

## Open questions
- Repair or just list the historic Edit-settled loans (pending user decision)?
- Delete-loan dialog doesn't warn that returns are permanently removed — change
  the wording? (UI text; user to decide.)
- The design-system visual reference artifact on claude.ai still shows the old
  light sidebar; update it?
- Earlier open item still pending: deleting unused files (`components/tables`,
  `components/forms`, `recent-sales`, `chart-components`, `ui/data-table`,
  `navigation/sidebar`, `invoices/invoices-manager`), which the user runs themselves.
