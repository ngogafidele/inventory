# B Ikaze Inventory

B Ikaze Inventory is a two-branch inventory, sales, and receivables
management application for **Gisozi** and **Kinyinya**. It supports the daily
operation of a physical-goods business: stock control, direct and credit
sales, returns, invoicing, expenses, alerts, and branch-level performance
reporting.

## Business Capabilities

- Manage branch-specific products, costs, selling prices, quantities, and low
  stock thresholds. In Kinyinya, products can also be sold in package units
  (a crate of 24 bottles, a sack of rice).
- Let managers and staff request new products or product edits, which the
  administrator approves or rejects.
- Receive stock from suppliers, updating quantity and cost price.
- Record paid sales through cash, bank, or mobile money.
- Record unpaid sales as customer loans with an expected payment date,
  collect them in instalments or with one payment across several loans, and
  print a customer statement PDF.
- Sell items bought from another shop when the branch has none, and track
  what is still owed to that shop on the Payables page.
- Process returns and restore returned items to stock.
- Produce sales invoices, proforma invoices, delivery notes, product catalogs,
  loan statements, management reports, income statements, and balance sheets
  in PDF format.
- Record operating expenses and calculate net branch performance.
- See each customer's and supplier's history on the Customers/Suppliers page.
- Notify users of loans and amounts owed to shops that are due today or
  overdue, and the administrator of pending product requests.
- Give administrators control of users, stock adjustments, stock receipts,
  product approval, reports, financial statements, and branch switching.

## Stores

Application data is isolated by store:

| Internal Key | Branch | Document Address |
| --- | --- | --- |
| `store1` | Gisozi | Kigali, Gisozi |
| `store2` | Kinyinya | Kigali, Kinyinya |

Products, sales, returns, invoices, expenses, receivables, alerts, and report
calculations are scoped to the selected branch. Administrators can switch
branches; other users operate in their assigned store.

## Technology

| Area | Implementation |
| --- | --- |
| Web application | Next.js 16 App Router, React 19, TypeScript |
| Database | MongoDB with Mongoose |
| Input validation | Zod |
| UI | Tailwind CSS and local UI primitives |
| Authentication | JWT session cookie and bcrypt password hashing |
| Documents | PDFKit |
| Icons | Lucide React |

This repository uses the installed Next.js version's documentation in
`node_modules/next/dist/docs/` as the source of truth for framework
conventions.

## Architecture

The application follows the App Router server/client boundary:

- `app/(dashboard)/*/page.tsx` loads authenticated, store-scoped data on the
  server.
- `components/*` contains interactive managers for forms, filters, mutations,
  dialogs, and client refresh behavior.
- `app/api/**/route.ts` implements authenticated mutations, JSON queries, and
  PDF downloads.
- `lib/db/models` defines persisted business records.
- `lib/db/validators` validates API payloads.
- `proxy.ts` runs on every request: it refreshes the session, logs out idle
  users, and sends the administrator to the password check before the
  dashboard and reports.
- `lib/auth` manages sessions, access checks, and store resolution.
- `lib/db` holds shared business rules such as sale lines, loan balances, and
  payables.
- `lib/financial` computes the income statement, balance sheet, and cash
  position.
- `lib/pdf` renders printable business documents.
- `lib/utils` contains branch identity, numbering, formatting, units, loan
  payment splitting, and Kigali time handling.
- `design-system/MASTER.md` is the styling reference for all UI work.

For a detailed functional and technical reference, see [DOCUMENT.md](./DOCUMENT.md).

## Key Workflows

### Sales And Stock

A sale snapshots item name, SKU, unit, cost/base price, selling price, and line
total. Creating a sale decreases branch stock. Editing or deleting a sale
reconciles stock so inventory continues to reflect the recorded transactions.

### Customer Loans

An unpaid sale stores customer and expected-payment details. It remains a sale
for revenue and stock purposes, but appears in the Loans view until payment is
collected. Payments can be recorded in instalments; each one is stored with
its method and date, and the loan is settled when the balance, after payments
and returns, reaches zero. One customer payment can also be split across
several of that customer's loans, oldest due date first. An administrator may
delete an unpaid loan, which reverses the sale, restores its stock, and
permanently removes its returns.
A deleted loan can be restored; see [DOCUMENT.md](./DOCUMENT.md).

### Returns

Returns add items back into branch stock and reduce revenue and gross profit in
reporting.

### Items From Other Shops

A sale line can be an item bought from an outside shop. It never touches
stock; what is owed to the shop is tracked on the Payables page and appears
on the balance sheet as Accounts Payable.

### Reporting

Reports combine sales, returns, inventory valuation, expenses, unpaid amounts,
and product movement. The financial statements add an income statement for a
period and a balance sheet as of a date. Financial dates are interpreted in
Kigali time.

## Roles And Access

| Role | Typical Access |
| --- | --- |
| Admin | Everything, in both branches: users, stock adjustments and receipts, product approval, reports, financial statements, sale edits, and deletions. Only one admin exists. |
| Manager | Daily operations in the assigned branch, plus editing invoices, proformas, and delivery notes |
| Staff | Daily operations in the assigned branch: sales, returns, loans, payables, expenses, documents, and product requests |

The administrator re-enters their password to open the dashboard, Visual
Reports, or Financial Reports, and every user re-enters theirs to delete a
record. All API requests resolve a permitted store from the authenticated
session before accessing operational data.

## Configuration

Create an environment configuration appropriate to the deployment. The
application reads:

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Signs authentication sessions |
| `APP_URL` | Production password reset | Public base URL used in reset links |
| `RESEND_API_KEY` | Password reset email delivery | Resend API credential |
| `PASSWORD_RESET_EMAIL_FROM` | Password reset email delivery | Sender address |

## Development

Install dependencies and run the local server:

```bash
npm install
npm run dev
```

Available commands:

```bash
npm run dev
npm run build
npm run start
npm run lint
node --test tests/
```

The tests check business logic (sale lines, product edits, loan payment
splitting) without a database.

## Project Structure

```text
app/
  (dashboard)/       Authenticated operational pages
  api/               JSON and PDF route handlers
components/          Interactive features and UI primitives
design-system/       Styling reference (MASTER.md)
lib/
  auth/              Session and permission utilities
  db/                Models, validation, business rules, and database connection
  email/             Password-reset email
  financial/         Income statement, balance sheet, and cash position
  pdf/               Document generators
  utils/             Shared formatting, units, and branch/time utilities
tests/               Business-logic tests
types/               Shared TypeScript contracts
public/              Static assets and branding
proxy.ts             Per-request session refresh and access checks
```

## Operational Invariants

- Every operational record belongs to a store, and store access must be
  checked before it is read or changed.
- Stock must never be reduced below zero.
- Paid sales store a payment method; unpaid sales store receivable details.
- Loan settlement does not alter stock because stock was deducted when goods
  were issued.
- Deleting a sale hides it from every business figure along with its invoice
  and payables; restoring it brings them back.
- Sale lines bought from other shops never move stock.
- Customer-facing PDFs must use the identity of the active branch.
