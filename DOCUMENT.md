# B Ikaze Inventory - System Reference

## 1. Purpose

B Ikaze Inventory supports the operation of two physical retail branches:
**Gisozi** and **Kinyinya**. The system records stock movement, sales revenue,
credit exposure, expenses, and printable customer or management documents.

This document describes implemented behavior. It is intended for product
owners, operators, support staff, and engineers maintaining the application.

## 2. Business Model

The business earns income by selling stocked products at a selling price above
their recorded cost. It also offers customer credit through unpaid sales
referred to in the interface as loans.

The primary financial relationships are:

```text
Net revenue = recorded sales - recorded returns
Gross profit = net revenue - cost of goods represented by sold/returned items
Operating profit = gross profit - recorded expenses
Receivables = unpaid loan sales awaiting collection
```

## 3. Branch Model

| Key | Branch | PDF Address |
| --- | --- | --- |
| `store1` | Gisozi | Kigali, Gisozi |
| `store2` | Kinyinya | Kigali, Kinyinya |

Branch separation is a core control:

- Products and on-hand quantities are branch-specific.
- Sales, returns, invoices, expenses, alerts, and adjustments belong to one
  branch.
- Dashboards, reports, notification queries, and PDFs operate on the active
  permitted branch.
- Invoice and proforma sequences are generated per branch and calendar period.

## 4. User Roles

### Administrator

The administrator can operate across both stores and access restricted
management functionality, including the dashboard, reports, user management,
stock adjustments, product administration, and corrective sale deletion.

### Manager And Staff

Non-admin users operate against their assigned store. They have access to
daily business workflows exposed by the interface, such as products, sales,
returns, billing, expenses, loans, and alerts. Specific management actions are
limited by authorization checks in the route handlers and UI.

### Sessions

- Authentication is stored in an HTTP-only JWT cookie.
- The session records the user, role, permitted stores, and selected store.
- Admin idle timeout is one hour; staff idle timeout is six hours.
- Requests refresh active sessions and reject expired or inactive users.

## 5. Functional Modules

### Products And Stock

A product records branch ownership, SKU, unit, quantity, low-stock threshold,
cost price, and selling price. Product names and SKUs are unique within each
branch.

#### Package units (Kinyinya only)

In the Kinyinya branch (`store2`) a product has a base unit, the smallest
amount it is ever sold in (a bottle, a piece, a gram), and can also have
package units. Each package unit is a fixed number of base units with its own
selling price, for example:

| Product | Base unit | Package units |
| --- | --- | --- |
| Soda | bottle | crate = 24 bottles |
| Rice | g | kg = 1,000 g, sack = 50,000 g |
| Soap | pcs | box = 24 pcs |

Stock, the low-stock threshold, the cost price, and the product's own selling
price are all per base unit. Stock can be received, sold, and returned in any
of a product's units; the quantity is converted to base units before stock
changes, so selling one crate takes 24 bottles. Quantities may have up to
three decimals as long as they convert to a whole number of base units
(1.5 kg is 1,500 g). Stock is displayed broken down by unit, for example
"7 crate + 19 bottle". Stock adjustments are entered in the base unit.

Each sale, return, and receipt line keeps the unit it was entered in and that
unit's size at the time, so changing a product's package units later does not
change past records. A sale can include the same product in two units (a crate
and some loose bottles); each is returned in its own unit.

The cost price is entered and shown per the product's cost unit: by default
its largest package unit, or another unit chosen on the product form. It is
stored per base unit, so 12,000 per crate of 24 is kept as 500 per bottle.
Receiving stock sets the cost to the supplier price, converted the same way.

Gisozi (`store1`) does not use package units: its products have a single unit
and whole-number quantities, as before. The list of branches that use package
units is `PACK_UNIT_STORES` in `lib/utils/constants.ts`.

#### Adding products and approval

Administrators add products directly. Managers and staff use the same form
through **Request Product**, which creates a product request rather than a
product. A request is kept in its own collection (`ProductRequest`), so it
cannot be sold, returned, adjusted, or counted in stock value or reports until
it is approved.

Administrators see pending requests above the product list. **Review** opens
the request in the product form, where any field can be corrected, and
**Approve product** creates the product (and its opening supplier receipt, if
one was entered) in a single transaction. **Reject** records an optional
reason. The submitter sees their pending requests, can withdraw one before it
is reviewed, and sees rejections with the reason for 30 days.

A request is refused at submission if a product, or another pending request,
already has the same name in the branch. The name is checked again on
approval.

#### Product edit approval

Managers and staff use **Request edit** on an existing product in their branch.
They can propose names, prices, units/package units, cost units, and low-stock
thresholds. Stock quantity remains in the receipt and adjustment workflows.
The live product stays unchanged while the request is pending.

The header notification bell shows administrators pending new-product and edit
requests for the selected branch, alongside loan notifications. Entries identify
the product, request type, submitter, and submission time; selecting one opens
its review form. Requests refresh on opening the bell, returning focus to the
window, and completing request actions. Already-reviewed or withdrawn links
show an unavailable notice instead of opening an outdated review.

Administrators review edits in the same queue as new-product requests. The
review shows current and requested values and lets the admin change the proposal
before choosing **Approve changes**, or reject it with a reason. Submitters can
withdraw pending requests and see recent rejection reasons.

Approval updates the product and records the reviewer, review date, and final
approved values in one transaction. Original and requested values are retained.
If catalog details changed after submission, approval is blocked; reject the
stale request and submit a fresh one. Stock movement alone does not invalidate
a request, and approval never overwrites current stock quantities.

Inventory changes occur through:

- Sales, which deduct quantity.
- Returns, which restore quantity.
- Admin stock adjustments, which record a reason and add or remove quantity.
- Corrective deletion of a sale, which restores its sold quantity.

Low-stock alerts are synchronized after inventory-changing operations.

### Sales

A sale contains one or more item snapshots. Snapshotting prices and product
descriptions preserves the commercial record even if the product master is
changed later.

Paid sales require a payment method:

- Cash
- Bank
- Mobile money

Unpaid sales carry receivable details:

- Customer name
- Customer phone number
- Expected payment date

Sales edit and deletion operations reconcile inventory and prevent negative
stock. Editing a sale that has an invoice also updates the related invoice
items and total.

### Loans And Collections

The Loans view represents unpaid sales, not a separate loan ledger. This is
important operationally: goods leave stock when the unpaid sale is recorded,
not when the money is later collected.

Users can:

- Search outstanding customers by name or phone number.
- Download a customer statement PDF.
- Mark a balance as paid and capture the payment method.

Administrators can delete an unpaid loan as a correction. Deletion restores
stock and is rejected if the sale already has an invoice.

Loan notifications identify accounts due today or already overdue and refresh
when relevant sales are created, settled, or deleted.

### Items From Other Shops And Payables

When a customer wants something the branch does not have, staff can buy it
from an outside shop and sell it on in the same sale. On the sales form, a
line is either **From stock** or **From another shop**; one sale can mix both.

A line from another shop (a *sourced* line) records the item name, unit,
quantity, selling price, the price paid per unit, and the shop's name. It has
no product and never touches stock: there is no stock check, no stock
movement, and no low-stock alert. Its cost of goods is the price paid, so
reports show its profit like any other line.

For each shop on a sale, the form has a **Paid** checkbox, unticked by
default:

- **Ticked:** the shop was paid in full now, with cash, bank, or mobile money.
- **Unticked:** the amount is owed to the shop. A date to pay by is optional;
  only owed amounts with a date appear in the notification bell.

Each shop on a sale gets one payable record (`SupplierPayable`), created in
the same transaction as the sale. The **Payables** page lists what is owed,
flags overdue amounts, and records payments to a shop (part or full). Staff
and administrators can both record sourced lines and payments. Payables due
today or overdue appear in the header notification bell with loan reminders.

Rules:

- Sourced lines cannot be returned through Returns. An administrator corrects
  the sale instead.
- Editing a sale keeps payments already made to a shop. The edit is refused if
  it would remove a shop that has been paid, or lower a shop's cost below what
  was paid to it.
- Deleting a sale hides its payables; restoring the sale brings them back.
- Cash & Bank decreases by each payment to a shop on the day it is paid.
  The unpaid remainder appears on the balance sheet as **Accounts Payable**.
- The shops also appear under Suppliers on the Customers/Suppliers page.

### Returns

Returns restore returned product quantities to inventory and are included as
reductions to revenue and gross profit. The data model also supports
replacement items for exchange-related workflows.

### Invoices And Proformas

Sales invoices formalize a recorded sale for a customer. Proformas represent
pre-sale or quotation documents and can be created from sale data or entered
items.

Documents are numbered by branch and month:

```text
INV-YYYYMM-NNNN
PF-YYYYMM-NNNN
```

### Expenses

Expenses record branch-level operating costs with description, date, optional
category and notes, and payment method. Reports deduct expenses from gross
profit.

### Reports

Administrative reports provide:

- Revenue and cost of sales
- Expenses and profit
- Inventory cost and retail valuation
- Sales and product counts
- Outstanding loan value
- Amounts owed to other shops ("Owed to Shops") for items bought in the period
- Product movement and recent sales

Reports use a selected date range and are available in both screen and PDF
form.

## 6. Documents

The application produces these customer-facing or management PDFs:

| Document | Route Area | Branch Identity |
| --- | --- | --- |
| Sales invoice | `app/api/sales-invoices/[id]/pdf` | Active branch address |
| Proforma invoice | `app/api/proformas/[id]/pdf` | Active branch address |
| Product catalog | `app/api/products/catalog/pdf` | Active branch address |
| Outstanding statement | `app/api/outstanding/pdf` | Active branch address |
| Management report | `app/api/reports/pdf` | Active branch label |

All business date formatting and date-range boundaries use Kigali time.

## 7. Technical Architecture

### Rendering Boundary

Dashboard pages are Server Components that authenticate the request and load
store-scoped database records. Interactive manager components receive
serializable initial data and use route handlers for user-triggered changes.

### API Boundary

Route handlers under `app/api`:

- Authenticate the user.
- Resolve and authorize the requested store.
- Validate write payloads using Zod.
- Apply database operations.
- Return JSON or binary PDF responses.

### Persistence

MongoDB collections represented by Mongoose models include:

- `User` and `UserLoginLog`
- `Product` and `Category`
- `Sale` and `Return`
- `Invoice` and `Proforma`
- `Expense`
- `SupplierPayable` (what is owed to outside shops for sourced sale lines)
- `StockAdjustment`
- `Alert`
- `NumberSequence`
- `PasswordResetToken`

## 8. Directory Guide

| Directory | Responsibility |
| --- | --- |
| `app/(dashboard)` | Authenticated pages and server-side data composition |
| `app/api` | Route handlers for data operations and generated documents |
| `components` | Interactive application features and reusable UI |
| `lib/auth` | Authentication, sessions, store access, and permissions |
| `lib/db/models` | Persisted data models |
| `lib/db/validators` | Incoming payload validation |
| `lib/pdf` | PDF rendering implementations |
| `lib/utils` | Shared business formatting, time, sequence, and constants |
| `types` | Cross-layer contracts |

## 9. Maintenance Rules

- Preserve store scoping on every query and mutation.
- Preserve stock reconciliation when changing sale or return behavior.
  Sourced sale lines (`source: "sourced"`) have no `productId` and must be
  skipped by any code that moves or rebuilds stock (use `stockLinesOf`).
- Keep financial calculation changes consistent between screen reports and PDF
  reports.
- Keep document branch identity aligned with the selected store.
- Use Kigali time utilities for business dates, due dates, and reporting
  boundaries.
- Review the installed Next.js documentation in `node_modules/next/dist/docs/`
  before changing framework-facing patterns.
