# Inventory Management System — Design System (MASTER)

Source of truth for all UI in this app (B Ikaze Inventory). Page-specific
overrides go in `design-system/pages/<page>.md` and win over this file.

Stack: Next.js 16 App Router, shadcn (`radix-nova` style), Tailwind CSS v4
(tokens live in `app/globals.css` — there is no `tailwind.config`), lucide-react.

---

## 1. Direction

**Style: Data-dense operations dashboard.** Calm, flat, precise. The UI is a
tool used all day, so it should be quick to scan and steady, without decoration.

- Flat surfaces separated by 1px borders, not shadows or gradients.
- Brand stays recognisable: **navy `#002050`** as primary, **orange `#f08010`**
  as the brand accent, used sparingly (active marks, focus, highlights).
- Color carries meaning (stock status, money in/out), not decoration.
- Density: compact rows and controls on desktop; ≥44px touch targets on mobile.

Avoid: background gradients/radial glows, backdrop-blur on content surfaces,
uppercase tracked micro-labels everywhere, raw Tailwind palette colors
(`sky-50`, `indigo-950`…) in components, emoji icons, decorative motion.

---

## 2. Color tokens

All components use semantic tokens (`bg-card`, `text-muted-foreground`,
`text-warning`…). Never raw hex or palette classes in components.

### Light (`:root`)

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--background` | `#f6f8fb` | App canvas | — |
| `--foreground` | `#0f172a` | Body text | 16.8:1 on bg |
| `--card` / `--popover` | `#ffffff` | Surfaces, dialogs, menus | — |
| `--primary` | `#002050` | Primary buttons, active nav | white text 15.9:1 |
| `--primary-foreground` | `#ffffff` | | |
| `--secondary` | `#eef2f7` | Secondary buttons, chips | |
| `--secondary-foreground` | `#002050` | | |
| `--muted` | `#eef2f7` | Table header, subtle fills | |
| `--muted-foreground` | `#566175` | Secondary text, labels | 6.25:1 on card, 5.56:1 on muted |
| `--accent` | `#e9eef6` | Hover/highlight surface (menu items, rows) | fg 15.3:1 |
| `--accent-foreground` | `#0f172a` | | |
| `--brand` *(new)* | `#f08010` | Orange marks: active-nav bar, logo accents, chart series | non-text only |
| `--brand-foreground` *(new)* | `#a34f00` | Orange **text** on light surfaces | 5.71:1 |
| `--border` | `#dde3ec` | Dividers, card borders (decorative) | |
| `--input` | `#7b889b` | Form control borders | 3.6:1 (meets 3:1 non-text) |
| `--ring` | `#c2620a` | Focus ring | 4.16:1 on white |

### Dark (`.dark` class, opt-in)

**Light is the default.** Dark mode is not taken from the OS setting; it
applies only when a `.dark` class is on `<html>`. The tokens below are ready,
but switching them on needs a theme toggle (listed as a suggested logic
change), so until then every user sees light mode.

| Token | Value | Notes |
|---|---|---|
| `--background` | `#0a1220` | |
| `--foreground` | `#e7ecf3` | 15.8:1 |
| `--card` / `--popover` | `#101b2e` | |
| `--primary` | `#f59a3c` | Orange becomes primary on dark (navy has no contrast) |
| `--primary-foreground` | `#0a1220` | 8.5:1 |
| `--secondary` / `--muted` | `#17243a` | |
| `--muted-foreground` | `#9aa7ba` | 7.1:1 on card |
| `--accent` | `#1a2a44` | Hover surface, fg 12.1:1 |
| `--brand` | `#f59a3c` | |
| `--brand-foreground` | `#f8b46a` | |
| `--border` | `#22324b` | |
| `--input` | `#5f7596` | 3.67:1 |
| `--ring` | `#f59a3c` | 7.9:1 |

### Semantic status (both modes)

Each status has a text/icon color and is used on a 10% tint (light) / 15% tint
(dark) of itself. All text-on-tint pairs ≥ 4.5:1.

| Meaning | Token | Light | Dark | Inventory use |
|---|---|---|---|---|
| Success | `--success` | `#0d7350` | `#3ccf98` | In stock, paid, approved, money in |
| Warning | `--warning` | `#935600` | `#f2b84b` | **Low stock**, pending, due today |
| Danger | `--destructive` | `#c42121` | `#f87171` | **Out of stock**, overdue, delete, errors |
| Info | `--info` *(new)* | `#1c5cab` | `#6aa7ff` | Neutral notices, proformas, drafts |

Rule: status is never color-only — always pair with an icon or a text label
(e.g. `AlertTriangle` + "Low stock").

### Charts

Keep the existing validated `--viz-revenue / --viz-cost / --viz-profit /
--viz-loss` series. `--chart-1…5` follow: navy, orange, info, success, muted.
Gridlines use `--border`; axis text uses `--muted-foreground`.

---

## 3. Typography

**Geist Sans** (UI) + **Geist Mono** (codes: SKU, invoice numbers), already
loaded via `next/font` in `app/layout.tsx`. Fix: `--font-sans` must point at
`--font-geist-sans` (it currently references itself, so Geist never applies).

| Role | Class | Size / line | Weight |
|---|---|---|---|
| Page title (h1) | `text-xl sm:text-2xl` | 20–24 / 1.25 | 600 |
| Section title (h2) | `text-base` | 16 / 1.4 | 600 |
| Card/dialog title | `text-base` | 16 / 1.4 | 600 |
| Body / table | `text-sm` | 14 / 1.5 | 400 |
| Label | `text-sm` | 14 | 500 |
| Caption / helper | `text-xs` | 12 / 1.4 | 400 |
| KPI value | `text-2xl` | 24 / 1.2 | 600, `tabular-nums` |
| Eyebrow (sparingly) | `text-xs font-medium text-muted-foreground` | 12 | 500, no wide tracking |

- All money, quantities and dates in tables/cards: `tabular-nums`.
- Numeric columns right-aligned. SKUs and document numbers: `font-mono text-xs`.
- Inputs use `text-base` on mobile (avoids iOS zoom), `md:text-sm`.

---

## 4. Spacing, layout, radius, elevation

**Spacing:** 4px base. Use 1 / 2 / 3 / 4 / 6 / 8 (4–32px).
- Page padding: `p-4` mobile, `p-6` ≥lg. Section gap: `space-y-6`.
- Card padding: `p-4` (dense) / `p-5` (KPI). Form field gap: `gap-4`; label→input `gap-1.5`.

**Layout:** sticky top header (56px) + left sidebar (240px, sticky) ≥ md;
on mobile the sidebar becomes a horizontally scrollable nav strip under the header.
Content max width `max-w-[92rem]`. No horizontal page scroll; tables scroll
inside their own container.

**Radius:** `--radius: 0.5rem` (8px). Controls `rounded-md` (≈6px), cards and
dialogs `rounded-lg` (8px), badges `rounded-md`, avatars `rounded-full`.

**Elevation (shadows):**
| Token | Value | Use |
|---|---|---|
| `shadow-xs` | `0 1px 2px rgb(15 23 42 / .05)` | Cards, inputs (optional) |
| `shadow-md` | `0 4px 12px -2px rgb(15 23 42 / .10)` | Popovers, select menus |
| `shadow-xl` | `0 16px 40px -8px rgb(15 23 42 / .25)` | Dialogs |
Dark mode relies on borders; shadows stay but are less visible.

**Z-index:** header 30, popovers/menus 50, dialog 50 (overlay + content).

**Motion:** 150ms `ease-out` for hover/color; 150–200ms fade/zoom for
dialogs. No translate/scale on button press beyond `active:translate-y-px`.
Respect `prefers-reduced-motion` (disable animate-in/pulse).

---

## 5. Components

### Button
| Variant | Style |
|---|---|
| default (primary) | `bg-primary text-primary-foreground hover:bg-primary/90` |
| secondary | `bg-secondary text-secondary-foreground hover:bg-secondary/80` |
| outline | `border-input bg-card hover:bg-accent` |
| ghost | `hover:bg-accent` |
| destructive | tinted at rest `bg-destructive/10 text-destructive`, solid `bg-destructive text-white` on hover (quiet in table rows, clear on intent) |
| link | `text-primary underline-offset-4 hover:underline` |

Sizes: `default` h-9, `sm` h-8, `lg` h-10, `icon` size-9. On touch screens
(`pointer-coarse`) minimum height 44px. One primary button per view; icon-only
buttons always have `aria-label` or `sr-only` text.

### Input / Select / Textarea
`h-9 rounded-md border border-input bg-card px-3 text-base md:text-sm`,
placeholder `text-muted-foreground`. Focus: `ring-2 ring-ring ring-offset-1
ring-offset-background`. Invalid: `border-destructive ring-destructive/30`.
Disabled: `opacity-50 cursor-not-allowed`. Every control has a visible `<label>`;
required marked with `*`; errors appear directly under the field in
`text-xs text-destructive`.

### Table (primary data surface)
- Wrapped in a bordered card: `rounded-lg border bg-card overflow-hidden`;
  inner container `overflow-x-auto` (mobile horizontal scroll).
- Header: `bg-muted/60 text-xs font-medium text-muted-foreground h-9`, sticky where the list scrolls.
- Rows: `h-10`, cells `px-3 py-2 text-sm`, `border-b border-border`,
  hover `bg-accent/50`. Numeric cells `text-right tabular-nums`.
- Row actions: right-aligned ghost icon buttons (`size-8`, labeled).
- Empty state: centered icon (muted) + one-line title + hint + optional action, inside the table body.

### Card / KPI card
`rounded-lg border bg-card p-4 shadow-xs`. KPI: label `text-sm
text-muted-foreground` with 16px lucide icon in a `size-8 rounded-md
bg-muted` tile; value `text-2xl font-semibold tabular-nums`; optional
sub-line `text-xs`. Each card is tinted by its group with
`data-kpi-tone` (rules in `globals.css`): 12% background (20% for the light
brand orange), 30% border, icon tile a further 14%. Groups: `primary` inventory and activity, `success` money in, `info`
payments received, `brand` cost of goods, `destructive` money out or loss,
`warning` credit. Profit switches between `success` and `destructive` by sign.
Labels and values stay >= 4.59:1 and icons >= 3.89:1 on every tint. (6% was
invisible against the page background.)

### Badge (status pill)
`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium`
+ tint: `bg-{status}/10 text-{status} ring-1 ring-inset ring-{status}/20`
(dark: `/15`). Always include an icon or explicit word.

| Stock state | Badge |
|---|---|
| In stock | success + `CircleCheck` "In stock" |
| Low stock (qty ≤ threshold) | warning + `TriangleAlert` "Low stock" |
| Out of stock (qty = 0) | destructive + `CircleX` "Out of stock" |

### Dialog
Overlay `bg-black/50` (no blur). Content `rounded-lg border bg-popover
shadow-xl p-5`, `sm:max-w-md` default (confirmations); forms up to
`sm:max-w-2xl`. Content always caps at `100dvh - 2rem` and scrolls inside. Title `text-base font-semibold`; footer
right-aligned actions with Cancel (outline) before primary. Radix provides
focus trap, Esc to close, focus return; close button labeled "Close".

### Sidebar
**Dark in both themes**, so navigation reads as a separate band from the
light content area. The background is the same navy as the primary buttons
(`--sidebar` is linked to `--primary`), with the site orange for marks.
`bg-sidebar text-sidebar-foreground scheme-dark border-r` (desktop:
full-height sticky column, not a floating card). Use only the `sidebar-*`
tokens inside it; the page's `muted-foreground` / `foreground` are too dark on
it.

| Token | Light | Dark | Use | Contrast |
|---|---|---|---|---|
| `--sidebar` | `var(--primary)` (button navy `#002050`) | `#101b2e` | Background | — |
| `--sidebar-foreground` | `#ffffff` | `#e7ecf3` | Hovered and active labels | 15.9:1 |
| `--sidebar-muted-foreground` *(new)* | `#b4c0d4` | `#9aa7ba` | Inactive items, section labels | 8.6:1 (6.8:1 on hover) |
| `--sidebar-accent` | `#123a78` | `#1a2a44` | Active item fill; hover at 70% | white 11.0:1 |
| `--sidebar-border` | `#1d3f73` | `#22324b` | Edge and section dividers | decorative |
| `--sidebar-ring` | `var(--brand)` (site orange `#f08010`) | `#f59a3c` | Active bar, focus ring | 4.1:1 on active, 5.9:1 on navy |

Items `h-9 rounded-md px-3 text-sm font-medium text-sidebar-muted-foreground
hover:bg-sidebar-accent/70 hover:text-sidebar-foreground`. Active:
`bg-sidebar-accent text-sidebar-accent-foreground` + 3px left `bg-sidebar-ring`
indicator + `aria-current="page"`. Focus: `ring-2 ring-sidebar-ring`.
*(Future, needs logic change: group admin-only items under an "Admin"
heading.)* Mobile: horizontal scroll strip, no 2/3-column grid.

### Header
`h-14 border-b bg-card` sticky. Left: logo (32px) + "B Ikaze Inventory".
Right: notifications, store switcher (admin), user menu
block (name + role), logout (ghost). No backdrop blur.

### Skeletons
`bg-muted animate-pulse rounded-md`; match final layout dimensions to avoid
shift; disabled under reduced motion.

---

## 6. Accessibility checklist (WCAG AA)

- Text ≥ 4.5:1, large text/UI boundaries/focus ≥ 3:1 (values above verified).
- Visible `focus-visible` ring on every interactive element; never `outline-none` without a replacement.
- Skip link "Skip to content" → `<main id="main">`.
- `aria-current="page"` on active nav; icon-only buttons labeled.
- Labels bound to inputs; errors associated via `aria-describedby` where markup allows.
- Status never by color alone.
- Dialogs: focus trap, Esc, labelled title (Radix).
- Responsive: 375 / 768 / 1024 / 1440; tables scroll horizontally inside their card.
- `prefers-reduced-motion` honored.
