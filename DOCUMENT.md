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

There is exactly one administrator. The first one is created on the
**Setup Admin** page, which works only while no administrator exists; the
Users page cannot create another.

The administrator can switch between both stores and is the only user who can
open:

- Visual Reports and Financial Reports
- Users
- Stock Adjustments
- the full dashboard (other users see a reduced one)

Only the administrator can add, edit, or delete products directly, receive
stock from suppliers, edit sales, delete or restore sales, delete delivery
notes, and manage low-stock alerts.

### Manager And Staff

Non-admin users work in their one assigned store. They use the daily
workflows: products (read, and request new products or edits), sales,
returns, invoices and delivery notes, expenses, loans, payables,
customers/suppliers, and alerts. Managers can also edit invoices, proformas,
and delivery notes; otherwise managers and staff have the same access. Their
dashboard shows only today's
figures: sales, revenue, returns, loans, amounts owed to shops, expenses, and
cash and bank payments.

### Sessions

- Authentication is stored in an HTTP-only JWT cookie.
- The session records the user, role, permitted stores, and selected store.
- Admin idle timeout is one hour; staff idle timeout is six hours.
- Requests refresh active sessions and reject expired or inactive users.
- Opening the dashboard, Visual Reports, or Financial Reports asks the
  administrator to re-enter their password (the **Verify** page). The check
  stays valid for ten minutes, and while one of these pages is open the idle
  timeout drops to ten minutes.
- Deleting a sale, product, return, expense, or user, and restoring a sale,
  asks for the user's password again, every time. Opening a gated page does
  not count as this confirmation.
- Logins and logouts are recorded (`UserLoginLog`) and shown on the Users
  page.
- **Forgot password** works only for the administrator: a reset link is
  emailed (through Resend) and stays valid for 30 minutes. Other users have
  their password reset by the administrator.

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

#### Receiving stock

The administrator records stock bought from a supplier with **Receive** on a
product: the supplier's name and phone, the quantity (in any of the product's
units), and the unit cost. The receipt is kept (`ProductReceipt`), the stock
increases, and the product's cost price becomes the new supplier price,
converted to the base unit. Receipts are counted as money paid out in Cash &
Bank and appear under Suppliers on the Customers/Suppliers page.

#### Stock movement view

Each product has a read-only movement view that rebuilds its history from
receipts, sales, returns, replacements, and adjustments, with a running stock
balance and charts. Quantities are in the base unit.

Inventory changes occur through:

- Supplier receipts, which add quantity.
- Sales, which deduct quantity.
- Returns, which restore quantity (replacement items deduct it).
- Admin stock adjustments, which record a reason and add or remove quantity.
- Corrective deletion of a sale, which restores its sold quantity and reverses
  the stock effect of its returns.
- Restoring a deleted sale, which deducts its quantities again.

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

Only the administrator can edit, delete, or restore a sale. These operations
reconcile inventory and prevent negative stock. Editing a sale that has an
invoice also updates the related invoice items and total. A deleted sale is
kept for the record but left out of every business figure.

### Loans And Collections

The Loans view represents unpaid sales, not a separate loan ledger. This is
important operationally: goods leave stock when the unpaid sale is recorded,
not when the money is later collected.

Users can:

- Search outstanding customers by name or phone number, and filter by sale
  date.
- Download a customer statement PDF. It covers every unpaid loan with the same
  customer name (case ignored) and phone number, so a name typed differently
  on another sale appears on a separate statement.
- Record a payment against a loan, in full or in part, with its method (cash,
  bank, or mobile money) and an optional note. A payment cannot exceed the
  remaining balance. When the balance reaches zero the sale becomes paid,
  leaves the Loans view, and its invoice is marked paid.
- Record one **customer payment** that covers several loans. The user picks
  the customer, enters the amount and method, and sees a preview of how the
  money will be split before saving:
  - To find the customer, the user types part of their name or phone number
    (case, spaces and dashes are ignored) and picks from the matching
    customers, each shown with what they owe and how many loans.
  - The money pays the loan with the oldest due date first, then the next,
    until it runs out. Loans without a due date are paid last; loans with the
    same due date are paid oldest sale first.
  - The amount cannot be more than the customer owes in total. The app has no
    customer credit, so an overpayment is refused.
  - All of the customer's active loans count, whatever the search or date
    filters show.
  - The split is saved all at once: every loan gets its share or none does.
    If any of the customer's loans changed after the preview was shown, the
    payment is refused and the user is asked to refresh and try again.
  - Each loan stores its own share as an ordinary payment, so reports, cash,
    receivables, and invoices treat it exactly like a single payment. The
    shares of one customer payment carry the same `batchId`, and their note
    reads "Part of [amount] paid over [n] sales", followed by any note the
    user typed.
  - A customer is the name (case and surrounding spaces ignored) plus the
    phone number, as on the statement PDF. Loans typed with a different name
    or phone are treated as another customer.

How the balance is kept:

- Every payment is stored on the sale with its amount, method, date, and the
  user who recorded it. The remaining balance is the sale total, less
  payments, less the net value of any returns on the sale. A return can
  therefore reduce or settle a loan, and deleting a return can reopen one.
- A reopened loan gets its customer back from the sale, or from its invoice if
  the sale lost it. With neither, it is listed as "Unknown customer (sale
  ...)" with part of the sale number, so it is never merged with another
  customer's loans. It has no due date, so it
  does not appear in the notification bell until an administrator edits the
  sale and sets one.
- If someone else changes the loan (a payment, return, or edit) while a
  payment is being saved, the payment is refused and the user is asked to
  refresh and try again. This stops two payments recorded at the same moment
  from overpaying the loan.
- When an administrator edits an unpaid loan sale and sets it to paid, the
  unpaid remainder is recorded as a payment ("Loan settled") with the chosen
  method, dated the day of the edit. Editing a sale that was already paid
  records no new payment. If a payment is recorded on the sale while it is
  being edited, the edit is refused and the administrator is asked to refresh
  and try again.

How loans count in the financial statements:

- Cash & Bank includes a loan's money only through its dated payments, on the
  day each is received.
- Accounts Receivable on a date is each loan's total, less the payments and
  returns made before that date.

Administrators can delete an unpaid loan as a correction, after confirming
their password. Deletion:

- puts its stock lines back in stock;
- hides the sale, its invoice, and any amounts owed to other shops for it;
- **permanently removes its returns** and reverses their stock effect.

Deleted loans are listed under **Deleted Loans** for administrators and can be
restored. Restoring takes the full original quantities out of stock again,
brings back the invoice and payables, and recalculates the balance as the
sale total less payments. The returns are not brought back; re-record a
return if the customer did return goods.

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

### Invoices, Proformas And Delivery Notes

The **Invoices/DN** page holds all three document types.

Sales invoices formalize a recorded sale for a customer. An invoice follows
its sale: editing the sale updates the invoice's items and total, settling a
loan marks the invoice paid, and deleting or restoring the sale hides or
brings back the invoice.

Proformas represent pre-sale or quotation documents and can be created from
sale data or entered items.

A delivery note records goods handed over for one or more sales of the
branch. It stores the customer's name and location, the delivery location and
date, and who delivered the goods (name, optional phone, and date), and
copies the items from the selected sales.

On this page every user can create invoices, proformas, and delivery notes.
The administrator and managers can also edit them; only the administrator can
delete them. This is the one place where managers can do more than staff.

Documents are numbered by branch and month:

```text
INV-YYYYMM-NNNN
PF-YYYYMM-NNNN
DN-YYYYMM-NNNN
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

### Financial Statements

The **Financial Reports** page (administrator only) has two statements, each
also available as a PDF. Both read live records, so correcting an old sale,
return, or expense also changes the statements for that past period.

**Income statement**, for a date range (default: this month to today):

- Revenue: sales less returns.
- Cost of goods sold, and gross profit. Returned goods reduce both revenue and
  cost of goods.
- Expenses, and net profit.

It uses the same formulas as Visual Reports, so the two always agree. Sales
are dated by when they were recorded, returns by the date of their sale, and
expenses by their own date.

**Balance sheet**, as of a chosen date (default: today). These lines are
calculated automatically:

- **Cash & Bank:** money in (sales paid at the till, and loan payments)
  less money out (supplier receipts, payments to outside shops, expenses, and
  refunds for returns), each dated when the money moved.
- **Inventory:** each product's stock on that date, valued at the average
  cost of its supplier receipts up to that date.
- **Accounts Receivable:** what customers owed on loans on that date.
- **Accounts Payable:** what was owed to outside shops on that date.
- **Retained Earnings** and **Current Year Earnings:** net profit before and
  during the year of the as-of date.

The administrator adds anything else by hand, under current assets, fixed
assets, current liabilities, long-term liabilities, or equity: for example
equipment, a bank loan, or owner capital. These lines keep every version
(`BalanceSheetItem`): an edit or delete adds a new version, so a balance sheet
for a past date shows the lines as they stood then and never changes
afterwards. Cash & Bank does not track owner capital or drawings; enter them
as equity lines, or Cash & Bank can show a negative figure and the balance
check shows the gap.

### Customers And Suppliers

The **Customers/Suppliers** page lists the branch's customers (from sales)
and suppliers (from stock receipts and from items bought from other shops),
each with their transaction history. Selecting a name shows its sales or
purchases.

### Low Stock Alerts

The **Low Stock Alerts** page lists products at or below their low-stock
threshold. Alerts are created and cleared automatically as stock changes; the
administrator can also manage them by hand.

### Users

The **Users** page (administrator only) creates managers and staff, assigns
each to one store, changes their details and passwords, deactivates or
deletes them, and shows the login and logout history.

## 6. Documents

The application produces these customer-facing or management PDFs:

| Document | Route Area | Branch Identity |
| --- | --- | --- |
| Sales invoice | `app/api/sales-invoices/[id]/pdf` | Active branch address |
| Proforma invoice | `app/api/proformas/[id]/pdf` | Active branch address |
| Delivery note | `app/api/delivery-notes/[id]/pdf` | Active branch address |
| Product catalog | `app/api/products/catalog/pdf` | Active branch address |
| Outstanding statement | `app/api/outstanding/pdf` | Active branch address |
| Management report | `app/api/reports/pdf` | Active branch label |
| Income statement | `app/api/financial-statements/income-statement/pdf` | Active branch label and address |
| Balance sheet | `app/api/financial-statements/balance-sheet/pdf` | Active branch label and address |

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
- `ProductRequest` (new-product and edit requests awaiting approval)
- `ProductReceipt` (stock received from suppliers)
- `Sale` and `Return`
- `Invoice`, `Proforma`, and `DeliveryNote`
- `Expense`
- `SupplierPayable` (what is owed to outside shops for sourced sale lines)
- `StockAdjustment`
- `Alert`
- `BalanceSheetItem` (hand-entered balance sheet lines, kept as versions)
- `NumberSequence`
- `PasswordResetToken`

## 8. Directory Guide

| Directory | Responsibility |
| --- | --- |
| `app/(dashboard)` | Authenticated pages and server-side data composition |
| `app/api` | Route handlers for data operations and generated documents |
| `components` | Interactive application features and reusable UI |
| `lib/auth` | Authentication, sessions, store access, and permissions |
| `lib/db` | Database connection and shared business rules (sale lines, loan balances, payables, alerts) |
| `lib/db/models` | Persisted data models |
| `lib/db/validators` | Incoming payload validation |
| `lib/financial` | Income statement, balance sheet, cash position, and period handling |
| `lib/email` | Password-reset email |
| `lib/pdf` | PDF rendering implementations |
| `lib/utils` | Shared business formatting, time, units, sequence, loan allocation, and constants |
| `tests` | Logic tests (`node --test tests/`) |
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
