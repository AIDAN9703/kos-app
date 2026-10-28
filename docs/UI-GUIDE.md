# UI guide (admin, owner and broker portals)

How every staff, owner and broker screen should look and behave, so the
portals read as one product. Written 2026-10-28 for the UI pass after
Aidan's first walkthrough ("forms need a lot of work", "hard to see the
outlines of the boxes", "I like the little edit icon next to the fields",
"consistent UI, but also good UI").

The theme itself (colors, glass tokens, two themes) is in `app/globals.css`;
this file is about using it. Styling is shared through components and their
variants, never through exported class-string constants.

## Pages

- **Every page sits in `GlassPage`** (`shared/admin/components/glass.tsx`).
  List pages: `<GlassPage fill compact>`; the dashboard and the boat page:
  `compact`; detail pages: the default.
- **The top bar is `TopBand`** (`shared/admin/components/top-nav/TopBand.tsx`):
  the admin, broker and owner bars and the owner's answer-link pages all use
  it. The portal's name beside the logo is `PortalSwitcher`, which reads the
  names from `PORTAL_LINKS` ("Admin", "Broker portal", "Owner portal") and
  links home when the person has only one portal.
- **Title row: `GlassHeader`** with `back="/admin/…"` on every page you click
  into, never on top-level pages. Title `text-2xl font-semibold`. No
  eyebrow over the title.
- **A record's header** (trip, boat, owner) is `GlassHero`: the same glass as
  the other panels with the record's photo fading in on the right. Inside:
  back arrow + title + chips on top, a meta line, then stats on the left and
  actions on the right at the bottom. The photo goes beside the words only
  when the hero itself is at least 56rem wide; narrower (a phone, a tablet,
  the owner's one-column pages) it's a band across the top that fades out
  before the first line of text. Layout inside that follows the same switch
  uses the `@4xl/hero:` variant, not `md:`; the photo's `sizes` is
  `GLASS_HERO_SIZES`.
- **Cards are `GlassPanel`** with a `title` (15px semibold). Don't nest
  boxes in boxes: inside a panel use rows separated by hairlines
  (`border-b border-glass-border`), not inset tiles inside tiles. Headline
  numbers in a panel are `GlassFigure`s in one `<dl>`, split by hairlines.
- **List pages:** the title, then the round gold **+** button right after it
  (aria-label "New …"), then search and the pill filters. A toolbar that puts
  them on one row uses `ListTitle` (glass.tsx) for the title and the +.
  A row opens its record; no ⋯ column.

## Forms

- **Controls are `Input`, `Textarea`, `Select` (`SelectTrigger`),
  `MoneyInput`, `DatePicker`, `DateTimePicker` and `Checkbox`, unstyled.**
  Their look (fill, visible outline, rounded-xl, gold focus ring, red when
  `aria-invalid`) lives in the components (`shared/components/ui`). Don't
  pass classes that change height, radius, border, background or padding;
  pass only width or grid placement (`className="sm:col-span-2"`) or
  `text-right`. Default height is `h-10`. If one really must differ, say why
  in a comment.
- **A picker's trigger is `FieldButton`** (`shared/components/ui/field-button.tsx`):
  a button with the field look, the words in the placeholder color while
  `empty`, a chevron (`"down"`, or `"updown"` for a searchable list). Put it
  in a `PopoverTrigger asChild`. `fieldClass` is internal to
  `shared/components/ui`; features never import it.
- **Money is `MoneyInput`** (`shared/components/ui/money-input.tsx`): an
  `Input` with the leading `$`, the decimal keypad and tabular digits. It
  takes every `Input` prop, so each form keeps its own parsing and checks.
- **A day is `DatePicker`** (`shared/components/ui/date-picker.tsx`; value
  and `onChange` are plain days, "2026-11-21"); a day and a time on the
  boat's clock is `DateTimePicker`.
- **Every control has a `Field`** (`shared/components/ui/field.tsx`): the
  label over it, then a hint or the error under it. `optional` adds a quiet
  "optional"; `required` a red star. Never a bare `Label` + `space-y-*` div.
  With `htmlFor`, the hint or error has the id `${htmlFor}-message`: point
  the control's `aria-describedby` at it.
- **Group fields with `FieldGroup`** (a title and a hairline above). Two
  fields side by side: `grid gap-4 sm:grid-cols-2`.
- **A form in a side sheet is `FormSheet`** (`shared/components/FormSheet.tsx`):
  title, scrolling fields, Cancel + the gold action pinned at the bottom.
- **Dialogs** (`Dialog`): `DialogHeader` (title + one line), the fields,
  `DialogFooter` with Cancel (`variant="glass"`) and the gold action
  (`size="pill"`). `DialogContent` is already inset from a phone's edges
  with round corners; pass only a max width (`sm:max-w-md`).
- **Choices of two to six short options are pills** (`SegmentedPills` in
  `shared/admin/filters`); longer lists are a `Select`. `disabled` locks
  them while a change saves; a long set scrolls sideways in its own track.
  Page tabs are `SegmentedNav`; `fill` makes the pills share the row on a
  phone.
- No icons inside select triggers or inputs except a leading `$` for money
  and the calendar icon the date pickers draw themselves.
- A placeholder is an example ("Birthday, bachelorette"), never the label.

## Editing a record

- **Edit in place, one row at a time, with the pencil.** `EditRow`
  (`shared/components/EditRow.tsx`) for anything: label on the left, value on
  the right, a pencil; the pencil opens that row's inputs with Save and
  Cancel, and Save sends just that row. Inside an open row each input sits
  in a `RowField` (a `Field`). `EditableField`
  (`shared/components/EditableField.tsx`) is the same for plain text rows
  with a description under them (settings, the person page): the label
  `text-[13px]` muted over the value, as in EditRow's stacked rows. A
  number field passes `inputMode` (the phone's number keypad) and `compact`
  (a short input); money is `type: "money"` (a `MoneyInput`).
- The pencil is named "Edit {label}"; pass EditRow `editLabel` when that
  doesn't read well ("Edit Zelle contact", not "Edit send to").
- An open row's buttons: Save is the gold `size="pill-sm"`, Cancel the same
  size in `variant="glass"`.
- **No page-wide "Edit" modes** and no word "Edit" links: the pencil is the
  edit control everywhere. The row pencil is the one small icon button
  (`size-8`), so it stays "the little edit icon next to the fields".
- Something that isn't a single field (a price with many lines, rates for
  every length) opens with a pencil on its panel's title row and shows its
  own Save and Cancel.

## Buttons

Use the `Button` variants and sizes (`shared/components/ui/button.tsx`)
instead of repeating classes:

- **Primary:** gold, the default variant with `size="pill"` (h-10,
  rounded-full, px-5, semibold); in a header add `className="h-11"`.
- **Secondary:** `variant="glass"` with the same size. It has no border, so
  older `className="border-0"` on glass buttons is redundant. **No outline
  buttons.**
- **In a panel row** (the trip page's owner line, an open EditRow):
  `size="pill-sm"` (h-9, 13px).
- **One gold button per area: its next step.** In a work list (Today > Needs
  you, Money > To pay, Commissions payroll) each row may have one gold
  button, that row's next step.
- **Destructive** actions live in a ⋯ menu or a confirm dialog, in red text.
- **Icon buttons** are round, `size="icon-round"` (size-9), and always have
  an `aria-label`. The list pages' gold + is `size="icon"` and round (see
  `ListTitle`).

## Text

- Readable first: values `text-sm` (14px) or larger in `text-foreground`;
  labels and meta `text-[13px]`/`text-xs` in `text-muted-foreground`.
  Nothing smaller than 12px except a badge count; no `text-[10px]`/`[11px]`
  for anything a person has to read.
- Sentence case everywhere. No ALL-CAPS eyebrows except table headers.
- Money is `tabular-nums`, right-aligned in tables.

## States

- A block or a page that didn't load shows `RetryPill`
  (`shared/admin/components/RetryPill.tsx`): "<what> · Retry". Today's
  blocks, the bell, Money's tabs and the portals' error page all use it.

## Chips

- Status chips use the per-domain chip components (ring style, soft fill).
  Role chips are colored per role. No emojis or icons on chips.

## Menus

- `DropdownMenu`, `Select` and `Popover` render in a portal, so they always
  float above panels; don't add `z-index` hacks around them.
- The date grid (`Calendar`) is themed: the picked day is a gold circle,
  today has a hairline ring.

## Exceptions

- The Assistant (`/admin/assistant`) keeps its own violet look on purpose;
  only the text-size and round-button rules apply.

## Phones

- Check 375px wide: no sideways scroll, headers wrap, the gold button can
  take the full width, two-column field grids drop to one. Below sm the top
  bar shows the portal's name (the switcher, without the date) in place of
  the logo and Today; the menu sheet lists every page. Dialogs sit
  inset with round corners; the list pages' pager drops "Page x / y" and
  keeps the count on one line.
