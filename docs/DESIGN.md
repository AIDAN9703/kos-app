# KOS product design system

The look of the guest app (profile, trips, the trip page, messages) and the
target for every other screen. Written 2026-11-09 for the guest UI rebuild.
The bar is Airbnb and Boatsetter. The reference shots (an Airbnb thread on
desktop and phone, the Boatsetter inbox on desktop and phone) sit in
`docs/design/refs/` on Aidan's machine only: that folder is in `.gitignore`
because the shots show real people, emails and account details, and this
repo is public. Where this file is silent, match them.

The tokens live in `app/globals.css`, the primitives in
`shared/components/ui`, the shared blocks in `shared/components/blocks`. The
portals' glass kit is in `docs/UI-GUIDE.md`.

## Ground rules

1. **Feature code uses tokens only.** In `features/**` and `app/**`, never:
   `text-[Npx]`, `rounded-[…]`, `shadow-[…]`, hex colours, `slate-*` or
   `gray-*`, `bg-white` or `bg-sand`. Arbitrary layout values are fine
   (`w-[360px]`, `grid-cols-[…]`, `h-[calc(…)]`).
2. **Never restyle a primitive through `className`.** Only layout classes go
   there. A missing look is a new variant in `shared/components/ui`.
3. **One filled primary button per view.** Every other button is
   `secondary`, `ghost` or `link`.
4. **Say a status once:** one Badge, one sentence, one action. A fact is red
   at most once.
5. **Copy:** no `→`; at most one middle dot per line; sentence case; no
   uppercase eyebrows; no emojis.
6. **Weights:** 400 body, 500 only for an unread preview, 600 for anything
   titled.

`shared/lib/design-guard.test.ts` fails the tests on rule 1 in the folders it
guards; each area joins it once it's clean.

## Fonts

- **Figtree** is the one product face (`--font-sans`, sitewide). It is the
  closest free match to Airbnb Cereal, built for 14–16px UI, and narrower
  than Montserrat, so long boat names stop truncating.
- **Montserrat** is only `font-display`: marketing hero h1s and the logo.

## Colour roles

| Role      | Token                               | Use                                                                          |
| --------- | ----------------------------------- | ---------------------------------------------------------------------------- |
| Ink       | `foreground` (#222)                 | Titles, body, values. Headings are never navy.                               |
| Meta      | `muted-foreground` (#6a6a6a)        | The only grey for text.                                                      |
| Accent    | `primary` (navy #27445c)            | The one primary action, Send, unread counts, progress fills.                 |
| Fill      | `muted` / `secondary`               | Selected rows, secondary buttons, icon circles, placeholders. Never a frame. |
| Hairline  | `border` (#ebebeb)                  | Pane, section and row splits.                                                |
| Card edge | `border-strong` (#ddd)              | Cards only.                                                                  |
| Status    | `success`, `warning`, `destructive` | Badges, plus one red sentence per fact.                                      |
| Bubbles   | `bubble`, `bubble-mine`             | Theirs and the viewer's own. Both light.                                     |
| Gold      | none                                | Never in guest chrome.                                                       |

The admin theme (dark, gold primary) defines the same tokens, so a
component reads right in both. The owner portal keeps the site's earlier
cool palette until its own pass.

## Type

| Use                               | Classes                                |
| --------------------------------- | -------------------------------------- |
| Page h1 (28)                      | `text-display font-semibold`           |
| Section h2 (22)                   | `text-heading font-semibold`           |
| Pane, card and row titles, totals | `text-lead font-semibold` (18)         |
| Reading text, bubbles             | `text-body` (16)                       |
| Secondary text                    | `text-meta text-muted-foreground` (14) |
| Timestamps, tags                  | `text-caption` (12)                    |
| Money                             | `tabular-nums`                         |

Nothing reads under 12px.

## Radius

| Element                             | Class             |
| ----------------------------------- | ----------------- |
| Bubbles, the composer               | `rounded-bubble`  |
| Bottom sheets                       | `rounded-t-sheet` |
| Buttons, inputs                     | `rounded-control` |
| Chip buttons, icon buttons, avatars | `rounded-full`    |
| Thumbnails 80px or smaller          | `rounded-thumb`   |
| Larger photos, cards, popovers      | `rounded-card`    |
| Tags                                | `rounded-md`      |
| Panes, lists, rows, sections        | none              |

Big radii only on conversational things; structure is square. Marketing's tags are
fully round (docs/UI-GUIDE.md, Themes).

## Surfaces

- Pages are flat white. Sand survives only as a marketing band.
- Sections split with `border-t border-border` plus whitespace; rows with
  `divide-y divide-border`.
- A `Card` (1px `border-strong`, 16px, no shadow) is only for a real object:
  the price or booking summary, an upcoming trip, a system message with an
  action. Never a card in a card.
- `shadow-overlay` is for overlays only; `shadow-raised` for the search pill
  only. No hover lift: motion is `transition-colors duration-150`.

## Spacing (4px base)

| What             | Value                    |
| ---------------- | ------------------------ |
| Gutter           | `px-4 sm:px-6 lg:px-10`  |
| Max width        | `max-w-[1120px]`         |
| Page top         | `pt-8 lg:pt-12`          |
| Between sections | `space-y-12`             |
| Title to content | `mt-4`                   |
| Rows             | `py-4`                   |
| Panes            | `p-6` (`p-4` on a phone) |
| Phone tap target | 44px or more             |

## Icons

Lucide, `strokeWidth={1.75}`, `size-5` (`size-4` in `sm` and `chip`
buttons). Function only: back, close, send (`ArrowUp`), search,
`ChevronRight` on rows that open something, `Check` on done steps,
`ShieldCheck` on the safety line, `Loader2`. No icons on nav labels,
headings, badges or text buttons.

## Primitives

- **Button** variants: `default` (filled navy, gold in the admin),
  `secondary` (grey fill), `ghost`, `link`, `destructive`, `glass` (portals),
  `warning` (amber, only the fix inside a `warning` Notice).
  Sizes: `default` (44), `sm` (36), `lg` (48), `icon` (40 round), `chip` (36
  round, "Details"), and the portals' `pill`, `pill-sm`, `icon-round`.
- **Badge** `tone`: `neutral` (the text color at 10%, solid so it reads on a
  photo), `info`, `success`, `warning`, `destructive`, `offer` (a promo code,
  gold on a gold tint in the admin), `count` (the round unread number).
- **Avatar** `size`: `xs` 24, `sm` 32, `md` 40, `lg` 48, `xl` 64; initials
  on a grey fill.
- **Card**, **Input**, **Textarea**, **Select**: one field look, 44px, 16px
  text at every width.
- **TabList / Tab**: underlined text tabs on a hairline, for route tabs and
  filters.
- **Separator**, **Skeleton**.
- **Blocks:** `KeyValueList` / `KeyValueRow` (label left, value right;
  `emphasis` `value`, `plain` or `total`) and `Notice` (a soft-filled
  message; its `warning` tone has an amber outline and title and holds the
  button that fixes it, and `note` is an instruction at 14px, inside a panel).

## Do and don't

| Do                                                            | Don't                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------ |
| A white page, split by 1px hairlines and whitespace           | A sand canvas with floating shadowed cards                   |
| One card, for the one real object                             | Cards inside cards, the same card around every section       |
| Ink headings; navy only on the one primary action             | Navy headings, navy bubbles, navy everything                 |
| Light grey bubbles for both sides, 16px text                  | Dark bubbles, 13px text                                      |
| A status once: one tag, one sentence, one button              | The same warning as a chip, a red line, a label and a banner |
| Plain links ("All trips"), a chevron only on a row that opens | Arrow links ("View trip →")                                  |
| Facts as key-value rows                                       | Meta strings strung together with middle dots                |
| A grey tile with a small boat glyph for a missing photo       | A navy crest tile                                            |
| Full-height panes and full-bleed rows on a phone              | A narrow column inside a tall empty card                     |
| Flat fills on buttons                                         | Gradients, shadows or outlines on buttons                    |
| Sentence case                                                 | Uppercase eyebrows, `font-light` subtitles, gradient text    |

## Not yet on the system

In priority order: the boat page and checkout, the site header and footer,
search results and boat cards, the auth pages, marketing pages (rewrite
`design.md` onto this system), the owner portal (white, Badge for
`ToneChip`, hairlines), and the admin and broker portals (Badge for their
status chips, TabList for `SegmentedPills`). Each joins the design guard
when it moves, and approved screens get Playwright `toHaveScreenshot`
baselines at 390 and 1440.

One known exception on the guest side: the settings page's inline edit rows
come from `shared/components/EditableField.tsx`, which the portals share.
Its Save and Cancel are the portal-only `pill-sm` and `glass` buttons, with
13px labels, and `EmailChangeField` keeps the same buttons so its rows
match. They move to `size="sm"` default and secondary when EditableField
moves onto the system with the portals, not before, so the portals don't
change on their own.
