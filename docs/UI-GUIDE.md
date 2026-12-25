# UI guide (admin, owner and broker portals)

How every staff, owner and broker screen should look and behave, so the
portals read as one product. Written 2026-10-28 for the UI pass after
Aidan's first walkthrough ("forms need a lot of work", "hard to see the
outlines of the boxes", "I like the little edit icon next to the fields",
"consistent UI, but also good UI").

The theme itself (colors, glass tokens, the themes) is in `app/globals.css`;
this file is about using it. Styling is shared through components and their
variants, never through exported class-string constants.

The product design system (tokens, type, primitives, the guest app's look)
is `docs/DESIGN.md`; it applies here too wherever this guide is silent.

## Themes

- **Two themes, chosen by who the screen is for.** The staff portals (admin, broker) are dark glass: `data-admin-theme` on `AdminShell`. The owner portal and the owner's links (`/o/[token]`, `/owner-invite`) use the website's light theme, made warm: `data-owner-theme` on the owner layout and `OwnerGlassFrame`. Both match on `<html>` in `app/globals.css`, so dialogs, sheets, menus and toasts follow with no per-component code.
- **Why:** owners are outside customers. They sign up on /list-your-boat and leave to /profile, both light, so a dark portal in between felt like another company. Brokers use the admin's own screens (Trips, the trip page, Calendar), so they keep its look and its training.
- **Warm, never plain white.** Aidan called the plain white version "bland and boring" (2026-10-08). The owner theme is:
  - the sand canvas `#f7f4ee`
  - opaque white cards with the site's 16px radius and card shadow, and no blur
  - the navy primary `#27445c`: the current pill, the main button
  - the site's navy crest in the bar
- **Gold on purpose for owners.**
  - `bg-highlight` as a fill: the current month's bar, a progress bar.
  - Gold-glow (`text-gold-glow`) only on navy.
  - Gold text on white only as `text-gold-deep` (#6a5d38).
  - Owner-facing chips stay semantic.
- **Components read tokens, never a dark-canvas assumption.**
  - Glass fills are `bg-glass-strong` (white 10% on dark, a slate tint for owners) with `hover:bg-glass-hover`. No `hover:brightness-*`: it does nothing on white.
  - Panel corners are `rounded-panel` (24px dark, 16px owner); `glass-panel` uses it.
  - No `rgba(255,255,255,…)`.
  - No `from-background/…` veils over photos: they turn milky on sand.
  - Behind a dialog is `bg-scrim`.

- **No section has a look of its own** (Aidan, 2026-12-23): every admin page uses the admin theme, and what matters stands out by its place, size and wording. Marketing's lists are laid out as Trips and the Directory are.

## Pages

- **Every page sits in `GlassPage`** (`shared/admin/components/glass.tsx`),
  one frame for every page: its padding is the top bar's gutters (px-4
  md:px-6 xl:px-12, py-4 md:py-6), so the content's left edge is always the
  logo's. Only the width differs, by portal, never between a list and a
  record: admin and broker pages are the default, capped at 1680px; owner
  pages and the owner's links are `width="site"`, the website's 1200px with
  px-4 sm:px-8 inside (the owner bar's row is the same). List pages whose
  table scrolls inside add `fill`. No hand-written `mx-auto max-w-*` column
  inside a page: a narrow message is a panel with a max width, not a
  narrower page.
- **One rhythm:** 20px between panels, and between a page's header and its
  content (`gap-5`; `GlassHeader` carries its own 20px under it); 20px
  inside a panel; 16px from a panel's title to its content.
- **The top bar** is one layout for every portal; see Top bar below.
- **Title row: `GlassHeader`** with `back="/admin/…"` on every page you click
  into, never on top-level pages. Title `text-2xl font-semibold` (24px), the
  one page-title size (`ListTitle` is the same). No eyebrow over the title.
  The Dashboard opens with its period row instead (its h1 is sr-only), on
  purpose: a title would only repeat the nav.
- **Hide money** (the Dashboard's period row, for someone who sees the money):
  a round glass pill, a `<label>` with the shared `Switch` (on = hidden), a
  `title` saying what it does and nothing under it (PORTALS 9.1). It is a
  display preference: the server leaves the money out, the pill only asks.
  It is never disabled while it saves (that would drop keyboard focus): a
  press meanwhile is ignored and the pill is `aria-busy`.
- **The tab title names only the page** ("Contact", "Sign in"), on the
  website too. The root layout's template adds " | KOS Yachts", and so do
  the admin, broker and owner layouts'. A page never adds the brand itself;
  a blog post's own SEO title is used exactly as written.
  `app/metadata-titles.test.ts` fails on a title that adds it.
- **A record's header** (trip, lead, boat, owner, person, the owner's boat
  and charter) is `GlassHero` with `RecordTitle` at the top: the back arrow,
  an optional line above the title (the ref, status chips, when it was made), the
  title, the same size for every record (30px on a phone, 36px from md), and
  a meta line under it. Then stats on the left and actions on the right at
  the bottom. A person's role chips, and an owner's neutral "Owner account"
  tag (plus "Kept by KOS"), sit beside the title (`titleAside`): right of it
  from sm, on their own line under it on a phone. **Header chips are display
  only, and a header has no pencils:** what a chip says is changed in the
  page's rows or its ⋯ menu (a person's admin and broker access is the Access
  row in Login details). The hero is the same glass as the other panels, with the
  record's photo fading in on the right. The photo goes beside the words
  only when the hero itself is at least 48rem wide (so a header that is only
  as wide as a page's main column still does); narrower (a phone, a
  tablet) it's a band across the top that fades out before the first line
  of text. On the owner's light pages pass `framed`: the photo is a picture
  with hard, rounded edges inset in the card (a band on top, or the right
  42%), since a fade turns milky on white. Layout inside that follows the
  same switch uses the `@4xl/hero:` variant, not `md:`; the photo's `sizes`
  is `GLASS_HERO_SIZES`.
- **Two columns are `GlassColumns`**, never one grid whose rows the panels
  share: the main stack (children) and the `side` stack are independent
  flex columns with the 20px gap, so a short panel never leaves a hole
  beside a long one. `split="8/4"` (the default) or `"7/5"`; one column
  below xl, the main stack first, or the side with `sideFirst`;
  `sideLabel` makes the side an `<aside>`. A side that should stay in view
  is `sticky`: it sticks at the page's top line and never runs past the
  screen (taller, it scrolls inside). A side with one or two facts belongs
  in the main column (or the header), not in a column of its own.
- **List pages:** the title, then the round gold **+** button right after it
  (aria-label "New …"), then search and the pill filters. A toolbar that puts
  them on one row uses `ListTitle` (glass.tsx) for the title and the +.
  A row opens its record; no ⋯ column. The pager (`AdminListPagination`)
  sits 20px under the table and hides itself at a count of 0. Toolbars sit
  20px above the table (`pb-5`).
- **Changing several rows at once** (Boats' Set region and Put live, `BoatsBulkBar`): a tick box
  leads each row, for roles that may make the change, and the header's ticks the page.
  While rows are ticked a glass bar sits over the table: "3 selected", the choice, one gold
  button, any other change in glass, and Clear. Each row saves on its own; one that can't stays ticked, and the bar
  lists it with the reason and a link.
- **Section rails (Settings and Marketing):** an area made of sections
  gets one left rail. Each section's page renders `SectionFrame`
  (`shared/admin/components/section-frame/`) with its area
  (`ADMIN_SETTINGS_AREA` or `ADMIN_MARKETING_AREA`, navigation-data.ts;
  Marketing's are Calendar, Idea Studio, Campaigns, Offers, Mailing list and Blog)
  inside its one `GlassPage` (`fill` on both for a list section), with its
  own `requirePage`. The frame draws the rail from lg (a sticky column of
  words under the area's name, one list with no group headings, the
  current one in SegmentedNav's neutral look, no icons
  or counts) and one
  `SegmentedNav` row above the page below lg. The current section is the
  longest one the path sits under, so an editor's address lights its list.
  The section's `GlassHeader` is its name, and its gold **New …** sits in
  that header's `actions` (`SectionNewButton`: the words from sm, the round
  + on a phone; Mailing list's is **Add contacts**); the toolbar under it
  holds search and filters. What a list can do that makes nothing new sits
  in a ⋯ at the toolbar's end (`MailingListMenu`: Export contacts, Sync
  unsubscribes), a glass `icon` button; what it's doing and what it found
  show beside the button, since the menu closes on a click. The editors (a
  post, a campaign, an offer) and one offer's page have no frame. A new section is
  one entry in its area's list, with its `access`.
- **An access level** is its colored badge (`PersonRoleChip`, the
  Directory's role chip: Super admin gold, Admin indigo, Operations blue,
  Finance lime, Marketing fuchsia), the same everywhere it shows: a member's
  row, the Access levels panel, the level cards, the person page's Access
  row. Under the badge, never a paragraph: two short lists side by side,
  **Can** on the left and **Can't** on the right (`AccessLevelLists`), each
  under a tiny muted heading tied to its list, a few plain words a line, no
  icons or bullets, the lines spaced wider than a wrapped line so each reads
  as one; they stack only when the box is too narrow for both. Super
  admin's Can't is a muted "Nothing". Screen readers hear "Can: a; b. Can't:
  c; d." (hidden punctuation; a semicolon between lines, since many lines
  have a comma of their own). The words live in one table
  (`TEAM_ACCESS_LISTS`, `features/team/domain/access-levels.ts`), each line
  with its proof against the permissions, run by a unit test. A line that
  names a section uses its name, and may add what it holds in brackets, so
  whoever gives the level sees it (Marketing's "Mailing list (guests' names,
  emails)"). The Access
  levels panel sits in `GlassColumns split="7/5"` (its loading screen too,
  drawing the same panel), so most lines fit on one line. Most access first
  on the list and the panel (Super admin, Admin, Operations, Finance,
  Marketing); the level cards put Super admin last.
- **Choosing one of a few levels** (Settings > Workspace members' access level):
  radio cards (`TeamAccessChoice`, `features/team/components/`), each a
  soft inset card with a round mark and the level's badge (the radio and
  its name), its Can and Can't lists under it; the whole card picks; the
  picked card goes neutral
  (gold stays the sheet's button), nothing is picked until someone picks,
  and arrow keys move between cards. A list of people with a status (the
  owner portal's Team, Settings > Workspace members) is hairline rows in one
  `GlassPanel`, the not-yet-signed-in under a small muted "Invited" label,
  the row's actions as glass `pill-sm` buttons beside a plain text chip.
- **A record's contact band** (the trip, lead, person and owner pages) is
  `ContactLine` (`features/trips/components/shared/ContactLine.tsx`) along the
  bottom of the hero: the email and the phone as text that copies on click
  (the copy icon shows on hover), then who it's assigned to on the right
  where the record has one (the person and owner pages pass
  `assignee={null}`). No mail or call buttons. A placeholder address
  (`@kos.placeholder`) reads as no email. With neither, the person page drops
  the band and the owner page shows its amber "Add an email or phone" band
  instead. The address and number are edited on the Details rows, never in
  the header.
- **The person page** (`/admin/directory/[id]`): the header is the name with
  its role chips, a meta line ("Joined Thu, May 15, 2025 · Owner of Test
  Owner", the owner links going to the owner page), then on the right the
  gold New trip for {first name} (guests, full width on a phone) and ⋯, a row
  that only shows when it has a button, then the contact band. The body is
  `GlassColumns split="7/5" sideFirst sticky`: Details, Login details, Broker
  (`PersonBrokerPanel`, an outside broker's rate, Zelle, owed, paid this year
  and clients), Consent (rows to read; Marketing email's ⋯ holds Unsubscribe),
  Captain details and Crew notes on the left, each only when it applies; on
  the right one Activity panel (`PersonStory`) whose pills switch to Trips
  (guests), Next 30 days (captains and crew, when it has rows), Assigned
  (staff, when it has rows) or Clients (a broker's, when they have some). On a
  phone the Activity panel comes first.
- **A person's ⋯** is a login's `UserActionsMenu`, or, for a record with no
  login, `RecordActionsMenu` (a guest record: Delete guest; a broker record:
  Reactivate, or Deactivate, then Delete broker). The plain items come first
  (the password email, Make a captain, Make crew, Reactivate); after a
  separator the red ones: Stop being a captain, Stop being crew, Deactivate,
  and Delete last. The separator shows only between the two kinds, never
  first or last. Every red item opens a confirm dialog that says what happens
  (Stop and Deactivate on a broker list the trips, the same hairline rows);
  Reactivate runs straight away. The menu shows only what this viewer may do:
  Delete only when nothing would be lost. When what keeps someone is
  something a person can lift (an owner's team, a broker's client for an
  admin), one muted line in Delete's place says so.

## Top bar

- **One bar for every portal: `PortalNav`** (`shared/admin/components/top-nav/PortalNav.tsx`) in a `TopBand`. `AdminTopNav` (admin, broker) and `OwnerHeader` only hand it the pages, the line under the name, the actions and the account menu. The owner's link pages (`OwnerGlassFrame`) use `TopBand` with the crest and the name alone.
- **From lg, one 72px row.**
  - Left: the logo (`PortalLogo`: the badge for staff, the site's navy crest for owners), then the portal's name (`PortalSwitcher`: a switcher when the person has two portals, else a link home) with a line under it (today's date, or the owner's name), then every page as a labelled `NavPill`. The current pill is the primary.
  - Right: the actions (search, the admin's + menu, the bell, Messages with its unread count, the admin's gear), then the avatar. The broker bar has no +: their one door, New trip or lead, is the Trips title's gold +.
- **Below lg, a top row and a pill track.**
  - The top row is the logo and name, the actions and the avatar. Below sm a bar with actions (admin, broker) drops the logo and the date to make room; the owner's keeps both.
  - Under it, the pages sit in a frosted track across the full width and share it equally. When they don't fit (the admin's seven and Settings on a phone), the track scrolls sideways, fades at the end that has more, and keeps the current page in view.
  - The admin's Settings is the last pill below md, where the gear is hidden.
- **The admin's seven pills** (Marketing last, since 2026-12-22) don't fit beside the controls below 1280px, so that bar keeps the top row and the full-width track under it until xl, joins the row from xl as labels alone, and shows the icons from 2xl (`PortalNav`'s `rowFrom`, `NavPill`'s `iconFrom`). Six or fewer join the row from lg, as before. A row that still doesn't fit scrolls sideways with the same fade instead of running under the controls, with room above and below for the current pill's glow and a focus ring.
- **A lone pill with no Settings** (Marketing's) shows only in the row, from lg; below lg it would be a bar that does nothing, and the section rail moves between its pages.
- **The bar lines up with the page.** `TopBand width` matches `GlassPage width`, so the logo's left edge is the content's:
  - `"app"` (admin, broker): the bar's gutters, a row capped at 1680px.
  - `"site"` (owner): the website's 1200px container with px-4 sm:px-8 inside.
- The bar's fill and shadow are tokens (`--bar`, `--bar-fade`, `--bar-shadow`): glass with a soft shadow on dark, solid white with a hairline for owners.
- **The avatar opens `AccountMenu`, the same 256px menu in every portal.** From top to bottom:
  1. The name and email.
  2. The portal's own items (`children`, `AccountMenuLink` for a link). Admin and broker: Your profile (`YourProfileLink`). Owner: Team, Switch owner, Your profile, or Back to admin in a read-only view.
  3. "Switch to …" for the person's other portals, then Captain dashboard for a captain, or Crew trips for crew who aren't captains: the one order sign-in uses too (`areasFor`: admin, broker, owner, captain, crew).
  4. View the website.
  5. Sign out, in red.
- The controls on the right are 40px circles with `hover:bg-glass-hover`. Every one has a name for screen readers: an `aria-label`, or, on one that can carry a count in its corner (Messages, `CircleLink`; the site's avatar), the name as `sr-only` text, since an `aria-label` would hide the count's words ("Messages, 3 unread").

## Panels

- **Cards are `GlassPanel`** with a `title` (15px semibold) and an optional
  `aside` on the right of the title row. The panel owns its insides: 20px
  padding, the title row, 16px between the title and the content (and
  between the things it holds). `className` is for layout only (width, grid
  placement, order), never padding, gap or radius; the radius comes from the
  theme (24px on the dark portals, 16px on the owner's).
- **`rows`** when the content is hairline rows that carry their own padding
  (`EditRow`, `EditableField`, the person page's panels): no gap between
  them and a thin bottom, so the title sits on the first row.
- **`flush`** for content that runs edge to edge (a photo, a table, a strip
  of `GlassFigure`s): no padding, clipped to the corners; a title keeps its
  padding above it. Never `className="p-0"`.
- **An email shown in the admin is `EmailPreviewPanel`** (Desktop or Mobile), and its test
  copy `SendTestButton` (`shared/admin/components`): Marketing and Settings > Automated
  emails use both.
- Don't nest boxes in boxes: inside a panel use rows separated by hairlines
  (`border-b border-glass-border`), not inset tiles inside tiles. Headline
  numbers in a panel are `GlassFigure`s in one `<dl>`, split by hairlines.

## Forms

- **Controls are `Input`, `Textarea`, `Select` (`SelectTrigger`),
  `MoneyInput`, `DatePicker`, `DateTimePicker` and `Checkbox`, unstyled.**
  Their look (`fieldClass`: the field fill, a visible outline,
  `rounded-control`, a 1px focus ring in `--ring`, gold in the admin, red
  when `aria-invalid`, 16px text) lives in the components
  (`shared/components/ui`). Don't pass classes that change height, radius,
  border, background or padding; pass only width or grid placement
  (`className="sm:col-span-2"`) or `text-right`. Default height is `h-11`,
  pickers (`FieldButton`) included. If one really must differ, say why in a
  comment. The tokens are in `docs/DESIGN.md`.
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
  label over it, then a hint or the error under it. `required` adds a red
  star. `optional` adds a quiet "optional", only on forms still to have their
  words gone through (`docs/BACKLOG.md` section 9): a new form doesn't pass it
  (see Text). Never a bare `Label` + `space-y-*` div.
  With `htmlFor`, the hint or error has the id `${htmlFor}-message`: point
  the control's `aria-describedby` at it.
- **The one exception is the floating-label field**, `FloatingInput` and
  `FloatingTextarea` (`shared/components/ui/floating-field.tsx`): the label
  rests inside the field and slides up once it is focused or filled, over a
  single hairline instead of a box. It carries its own label and error, so
  it takes no `Field`. Use it on open, roomy forms (an inquiry, a sign-up);
  dense product forms stay with `Field` + `Input`, whose label never moves.
  `tone="onDark"` is for a navy or photo band.
- **Group fields with `FieldGroup`** (a title and a hairline above). Two
  fields side by side: `grid gap-4 sm:grid-cols-2`.
- **A form in a side sheet is `FormSheet`** (`shared/components/FormSheet.tsx`):
  title, scrolling fields, Cancel + the gold action pinned at the bottom. What the
  button will do, when its label doesn't say it (Invite's "already has a KOS account"
  question, Manage's "also turns off Broker"), is its `notice`, above the buttons, so
  it's never scrolled out of view. A sheet that can't be acted on (a refusal) passes
  `hideSubmit`: only Close shows. A form that checks its own fields passes `noValidate`,
  so its red line under the field shows and not the browser's bubble (Add contacts).
- **Dialogs** (`Dialog`): `DialogHeader` (title + one line), the fields,
  `DialogFooter` with Cancel (`variant="glass"`) and the gold action
  (`size="pill"`). `DialogContent` is already inset from a phone's edges
  with round corners; pass only a max width (`sm:max-w-md`). `DialogHeader`
  leaves room for the close X, so a long title wraps before it; a dialog
  needs no `pr-8` of its own.
- **Choices of two to six short options are pills** (`SegmentedPills` in
  `shared/admin/filters`); longer lists are a `Select`, and so is one staff can add to
  (regions: `pickableRegions`). The Dashboard's and Financials' region choice is pills up
  to four regions, a menu past that (`RegionMenu`). `disabled` locks
  them while a change saves. Page tabs are `SegmentedNav` (also Settings'
  row of sections on a phone); `fill` makes the pills share the row on a
  phone. The track is as wide as its pills (no
  `self-start` or `w-fit` needed) and never wider than its column: a set
  that doesn't fit scrolls inside the track, fades at the end that has more,
  and keeps the picked pill in view. Don't wrap it in a scrolling div. Any
  other row that scrolls sideways uses `ScrollFade`
  (`shared/components/ScrollFade.tsx`).
- **A choice whose answers need lines of their own is a card each**, as the access levels
  are (`TeamAccessChoice`, `features/team/components`). The picked one is neutral, since
  gold is the form's button: `bg-foreground/10 ring-1 ring-inset ring-foreground/30`; the
  others are `bg-glass-inset ring-glass-border`. Every other choice is `SegmentedPills` or
  a `Select`.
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
  (a short input); money is `type: "money"` (a `MoneyInput`). When a row's
  one field has the row's own label (Phone, Name), the open row says it once;
  a field label that adds something ("Percent", "The email or phone their
  Zelle uses") stays.
- Row labels line up with the panel's title: no `px-1`/`pl-1` insets on
  rows or their footnotes.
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
- **One gold button per area: its next step.** In a work list (Money > To pay,
  Commissions payroll, Trips' Next) each row may have one gold
  button, that row's next step.
- **A form that fills a page keeps its button in `FormBar`, the bar at the bottom** (an offer, a
  campaign's draft, a blog post): one gold `size="pill"`, the full width on a phone or
  shared with Cancel. Its label never changes ("Create offer", "Review and send"), and it
  is never greyed out for something missing: it goes to the first field that needs
  something, and each one then says what under it. The line beside it says what's missing
  ("Missing: promo code, discount value") or that all sections are complete. If what it
  does costs KOS money, the whole bar becomes the amber `Notice` and takes a second press
  (`LossBar`). A field in focus stays clear of the bar (`scroll-mb-48`). The bar is opaque,
  down to the screen's edge: nothing shows through it.
- **`variant="warning"`** (amber) is only for the fix inside a warning `Notice`.
- **Destructive** actions live in a ⋯ menu or a confirm dialog, in red text,
  after a separator and last (Stop being a captain or crew, Deactivate, Delete
  on a person's ⋯).
- **Icon buttons** are round, `size="icon-round"` (size-9), and always have
  an `aria-label`. The list pages' gold + is `size="icon"` and round (see
  `ListTitle`).

## What stops someone

- **It shows on the page, with its fix beside it**, never only in a dialog, a
  tooltip or a toast: a `Notice` with tone `warning` (amber outline and title), the
  button that fixes it in `variant="warning"`. One block a page; several problems
  are rows in it.
- An instruction that needs a box is a `Notice` with tone `note`.
- A toast says something is done ("HOLIDAY deactivated", "Mailing address saved"), or
  what didn't happen and why ("Test email not sent").
- What's wrong with an answer is said under it, the server's refusals included. One
  sentence about several fields is said once, at the first. What the amber block already
  says isn't said again under its field, which only gets the red outline.

## Text

- **Labels are the standard professional names** (Aidan, 2026-12-23), the ones Mailchimp,
  Shopify or Stripe use: one to three words, sentence case. "Audience", "Subject line",
  "Preview text", "Button link", "Promo code", "Eligibility", "Usage limit". Never a
  question or a sentence ("Who gets it", "The page it opens", "How many times can it be
  used?"), and no "optional" after a label: show the default as the placeholder. Buttons
  are a verb and a noun ("Create offer", "Send test email"). A hint is one short fact, only
  where someone would get it wrong without it.
- A person never has to hover to read something they need.
- Readable first: values `text-sm` (14px) or larger in `text-foreground`;
  labels and meta `text-[13px]`/`text-xs` in `text-muted-foreground`.
  Nothing smaller than 12px except a badge count; no `text-[10px]`/`[11px]`
  for anything a person has to read.
- Sentence case everywhere. No ALL-CAPS eyebrows except table headers, and
  the owner Overview's navy "Next charter" label, in small caps on purpose:
  it copies /profile's KOS Points card, so the portal reads like the site.
- Money is `tabular-nums`, right-aligned in tables.
- **Days and times read one way.** A day is "Wed, Oct 28", with the year
  only when it isn't this year on the team's calendar ("Fri, Jan 1, 2027").
  A payment or payout date is short: "Oct 19". A time range on screen has no
  spaces around the dash ("9:00 AM–5:00 PM", `formatBoatWhen(…, { tight:
  true })`); emails and texts keep the spaced form. Helpers:
  `shared/domain/when-words.ts`, pure, for screens and domain files alike.
- **A time says whose clock it's on** (`shared/domain/zone.ts`; never format "zzz"
  yourself, it has no short name for some zones):
  - Guests and owners may be anywhere, so a time they read always names its zone:
    `withZone` ("Fri 2:15 PM EST"), or "Athens time" where there's no short name.
  - Staff read a boat's time with its zone only when the boat's clock isn't the team's at
    that moment: `withZoneIfAway` ("6:00 AM CST").
  - A deadline staff act on, and when something happened, is on the team's clock:
    `teamTime` ("2:00 PM", or "2:00 PM EST" when the boat is on another one).

## States

- A block or a page that didn't load shows `RetryPill`
  (`shared/admin/components/RetryPill.tsx`): "<what> · Retry". The Dashboard's
  blocks, the bell, Money's tabs and the portals' error page all use it.
- **Empty is one muted line in the panel the content would be in**
  (`shared/admin/components/EmptyState.tsx`, one import for both):
  `EmptyLine` inside a panel that holds other things ("No trips in the next
  7 days."); `EmptyState` when a whole list, tab or page is empty: the panel
  the list would be in, titled with what's missing, the line saying what
  fills it or what to try, and at most one `action`. No icons, no centered
  boxes, no full-height empty panels. Say it once, and make it true for the
  data.
- **A page that isn't part of someone's role** (an admin page whose permission
  their role doesn't hold) isn't an error: `requirePage` sends them to
  `/admin/not-for-your-role`, one `EmptyState` in the admin shell, "Not part of
  your role", a line saying who to ask, and a button back to their own first
  page (Back to Dashboard; Back to Marketing for Marketing). Hide a link or
  pill to such a page where the screen knows; the door refuses either way.
- **Every entry in the admin's shell names what it needs.** A pill, a settings
  or Marketing section, a + item, a command-bar page or a top-bar circle carries
  `access` (the page's `ADMIN_PAGE_ACCESS`, or its door's permission), and the
  shell shows it only to a role that holds it (`adminNavFor`, `settingsTabsFor`,
  `marketingSectionsFor`, `quickActionsFor`, `adminCommandPagesFor`;
  `useAdminCan()` in the browser). An area's pill (Marketing) needs any one of
  its sections and opens the first the viewer has. A new entry adds its
  `access`; a group left with nothing (no pills, no +, no gear) isn't drawn at
  all.
- **A control someone's role can't use isn't shown** on a page they can open:
  the page's view model carries a `can` flag from the same permission the
  door checks (the Directory's + for staff who can't add a guest, the person page's
  Make a captain and Deactivate, an owner's Team read-only without the
  owner's-team permission, the Calendar's `startsTrips`, Trips' `canCreate`).
  In a client part with no view model, `useAdminCan()` asks the same table
  (New owner's Zelle and contact, a boat's Delete, a Mailing list row opening
  the person only for a role that opens person pages). A form section that's left
  out says in one plain line who fills it in. The door still refuses it.
- **A panel with nothing to say is hidden**, not shown empty at full size;
  a list's pager hides at a count of 0.
- **A timeline is `TimelineStory`** (`features/inquiries/components/TimelineEntry.tsx`):
  the story by day, newest first. The old app's rows fold into "Earlier
  history (n)", collapsed; no raw enums or system strings; a failure goes
  once a later row shows that same thing went through.
- **Read-only (Open as owner, and an admin on what's a super admin's).** A panel
  that writes takes `readOnly` (or `canEdit`): pencils hidden (`EditRow` and
  `EditableField` take `readOnly`, which also drops the pencil's room so
  values reach the panel's edge), action buttons hidden or disabled, and a
  muted `text-[13px]` "Read-only" in the panel's aside or where the removed
  button was. The server refuses the write anyway; the page shouldn't offer
  it.

## Chips

- A trip's stage is `StageBadge`, a `Badge` tag (`docs/DESIGN.md`). Other
  status chips still use the per-domain chip components (ring style, soft
  fill) until they move to `Badge`. Role chips are colored per role, and a
  workspace member's access level is its role chip. No emojis or icons on
  chips.
- **`Badge` tones mean one thing each:** `success` is on or done, `info` coming up,
  `warning` needs someone, `neutral` over or not started, `destructive` failed, `offer`
  (gold on a gold tint) a promo code.
- Marketing moved to `Badge` on 2026-12-22, with no ring chips left there. A
  campaign's status (`CampaignStatusBadge`) and a blog post's
  (`BlogStatusChip`) share one tone mapping: Sent and Published `success`,
  Scheduled `info`, Draft and Archived `neutral`. The Mailing list's
  Subscribed (`success`) and Unsubscribed (`neutral`), and Sender details'
  "Required to send" (`warning`), are `Badge` too. An offer's status is Active `success`,
  Scheduled `info`, and Expired, Limit reached and Deactivated `neutral`
  (`STATUS_CHIP`). "3 remaining" and "Ends today" are amber text beside it, not a second
  tag.

## Menus and overlays

- **One overlay surface.** `DropdownMenuContent` (and sub-menus), `PopoverContent`, `SelectContent`, `DialogContent`, `SheetContent` and the command palette are `bg-popover` with one `border`, `shadow-overlay` and 16px corners (`rounded-card`), in both themes (`docs/DESIGN.md`). A sheet rounds only the corners that don't meet the screen's edge. Behind a dialog or a sheet is `bg-scrim`.
- **Don't restyle the surface.** Pass only:
  - a width (`w-64`, `w-[400px] max-w-[calc(100vw-2rem)]`)
  - `p-0` for edge-to-edge content (a list with search, a table)
  - `align` and `sideOffset`

  Never `rounded-*`, `bg-*`, `border-*` or `shadow-*`.
- **16px from a screen's edge.** Menus, popovers and selects default to `collisionPadding={16}`, so one opened near the edge of a phone moves in instead of touching it. Dialogs are already inset by 16px.
- Items are `rounded-xl` and highlight with `focus:bg-accent`. A destructive item is red text, last, after a separator.
- They render in a portal, so they always float above panels; don't add `z-index` hacks around them.
- The date grid (`Calendar`) is themed: the picked day is a circle in the primary, today has a hairline ring.
- Search (⌘K, admin and broker) is a `Dialog` on the same surface, 12vh from the top.

## Exceptions

- The KOS Agent (`/admin/assistant`) keeps its own violet look on purpose;
  only the text-size and round-button rules apply.

## Phones

- Check 375px wide: no sideways scroll, headers wrap, the gold button can
  take the full width, two-column field grids drop to one. The top bar's
  pages move to a pill track under it (see Top bar). Dialogs sit
  inset with round corners; the list pages' pager drops "Page x / y" and
  keeps the count on one line.
- The page frame is 16px from the screen's edges on a phone (the top bar's
  gutter, and the owner frame's px-4), 16px under the bar.
- `GlassColumns` is one column below xl: the main stack, then the side, or
  the side first with `sideFirst` (a trip's money). A sticky side only
  sticks from xl.
- Record titles are 30px on a phone; the back arrow stays beside the title
  block, never on a row of its own. A `framed` hero photo is a band across
  the top, 144px on a phone and 176px from sm.
