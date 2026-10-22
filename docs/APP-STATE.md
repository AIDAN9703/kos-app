# KOS App — State of the System

_Last verified: 2026-08-14 (against the codebase and both databases)._
Update the date when you re-verify. Claims here were checked, not assumed.

---

## Architecture

**Stack:** Next.js 16 (App Router, RSC + server actions) · TypeScript · Drizzle ORM on
Neon Postgres · Better Auth · Stripe Checkout · Resend (email) · Twilio (OTP) ·
ImageKit (media) · Google Maps/Places · shadcn/ui + Tailwind v4 · react-query + nuqs.

**Layering:** `app/` pages, API routes and `"use server"` actions → `features/*/*.data.ts`
(the data layer) → `features/*/*.service.ts` (queries) → `database/schema`. Shared
UI/helpers in `shared/`.

**Data layer.** A `*.data.ts` file is the only way pages, routes and actions read or
change data. Every function checks who is asking (`assertSignedIn` / `assertCan` in
`shared/lib/utils/auth-utils.ts`, which throw `AccessDenied`) and returns the narrowest
shape for that viewer. Entry points with no session prove themselves inside their data
function instead: Stripe's webhook signature (`payments.data.ts`), Resend's svix
signature (`inbound-email.data.ts`), a signed feed URL or `CRON_SECRET`
(`availability.data.ts`), a proposal link's token (`proposal.data.ts`). Actions and
routes stay thin: call the data function, refresh pages, and turn errors into
`{ success: false }` with `actionError` (or a status with `apiErrorFrom`).
`UserFacingError` / `AccessDenied` / `InvalidFields` (`shared/lib/errors.ts`) carry
messages safe to show; anything else is logged and replaced by a generic message.

ESLint (`eslint.config.mjs`) enforces the boundary: only services may import
`@/database/db`; only data files and services may import a service (or the Stripe
client). Areas: boats, search, deals (`deal.data` + `deal-money.data`), proposal,
booking requests, profile, owner portal, owner accounts, owner listings, boat catalog, users, crew
rosters, phone sign-in, availability/calendars, payments, inbound email, blog, add-ons,
settings, dashboard, admin search, uploads.

**Features:** bookings, boats, boat-catalog, availability, payments, users, profile,
profiles, listing, owner-listing, owner-dashboard, search, blog, marketing, media,
add-ons, auth, admin, booking-groups, app-settings, `_marketing`.

### Three conventions that matter

1. **One bookings table, one vocabulary.** An `INQUIRY` row is UPGRADED IN PLACE to
   `PROPOSED` → `BOOKED` → `COMPLETED` (`CANCELLED` off to the side). Same id, same
   history — never a second row. Payment (unpaid / deposit paid / paid) is a label
   derived from the payments ledger, never a status. `BOOKED` is the one status that
   blocks the calendar. (Migration 0060 retired DRAFT / PENDING / APPROVED / CONFIRMED.)
2. **Guest-first.** `bookings.userId` is nullable; every booking carries its own
   contact snapshot. Customers inquire and pay without an account.
3. **Money in cents** everywhere; dollars only at the display edge.

### Hard constraints

- **Multi-step writes are one transaction.** `database/db.ts` is a `pg` pool on Neon's
  pooled string (Vercel Fluid compute, `attachDatabasePool`). Wrap the writes in
  `withTransaction(async () => { ... })`: every `db` query inside it, in any service,
  joins the same transaction, and an error rolls it all back. Keep Stripe calls and
  emails outside it, after it returns. A best-effort step that catches its own errors
  uses `withSavepoint` so a failure doesn't spoil the rest. The pooler is PgBouncer in
  transaction mode: no SET, session advisory locks or temp tables outside a transaction.
  Better Auth's adapter runs with `transaction: true`.
- **Availability is enforced by a Postgres exclusion constraint**, so double-booking
  is impossible regardless of which code path writes.
- **Charter times are stored as absolute instants** (timestamptz) and displayed in
  the BOAT's timezone. See the timezone section below.

### Styling (two themes, one file)

`app/globals.css` follows shadcn's Tailwind v4 pattern:
- **Brand palette:** fixed values in `@theme` (`gold-accent`, `dark-card`, …).
- **Semantic colors:** mapped in `@theme inline` to plain variables
  (`--color-card: var(--card)`).
- **Site theme:** the plain variables live in `:root` (light, navy primary).
- **Admin theme:** the same variables under `html:has([data-admin-theme])` (dark, gold
  primary). The admin and broker layouts carry `data-admin-theme`, so the whole page,
  including dialogs, menus, sheets and toasts rendered into `<body>`, picks up the admin
  colors with no per-component code.

Rules:
- Components use semantic utilities only: `bg-card`, `text-muted-foreground`,
  `bg-success-soft text-success`, `bg-warning-soft`, `bg-info-soft`,
  `bg-destructive-soft`. Never hard-coded palette shades like `bg-green-50`; they ignore
  the theme.
- **To add a color:** a `--x` in both theme blocks, plus `--color-x: var(--x)` in
  `@theme inline`.
- **Never put `var()` inside the plain `@theme`.** Tailwind resolves it once at `:root`,
  so the admin value never applies. That was the old success/warning bug.

**Admin shell (2026-10-07).** Admin and the broker portal share one frame
(`shared/admin/components/AdminShell.tsx`). It's a top bar over a scrolling page area.
The sidebar and header it replaced are gone.
- **Top bar** (`shared/admin/components/top-nav/`): the logo, the portal name ("Admin"
  or "Brokers") and today's date on the left. In the middle, each page is a round pill
  that widens to its name on hover or focus; the current page stays open in gold.
  - The admin layout passes its controls on the right: search (⌘K), create, the
    notifications bell and Settings. The broker portal gets only its pill and the
    account menu.
  - Below lg, the pills move to their own row, which scrolls sideways.
- **Bell:** `features/admin/dashboard/NotificationsBell.tsx` shows the dashboard's
  "Needs action" queue. It loads from `GET /api/admin/notifications` (react-query), and
  refreshes every 5 minutes, on window focus and when opened.
- **Geometry:** the top bar, the page area (`AdminShell`) and `GlassPage`'s bleed share
  one side gutter (`px-4 md:px-6 xl:px-12`) and one max width, written inline in each
  with a comment pointing at the others. They aren't a constants file, at the user's
  request.
  - The max width is `max(1600px, 90vw)`: 1600px on a laptop, filling out on big
    monitors. Detail pages cap at `max(80rem, 72vw)`.
  - List tables are as tall as their rows (`AdminListShell`), stopping at the screen's
    height and scrolling inside.
  - Browser zoom changes the width the page sees: 67% on a 16" MacBook is about a 27"
    monitor, so check there as well as at 100% and phone width.
- **Page lists:** `ADMIN_NAV_ITEMS` and `BROKER_NAV_ITEMS` in
  `shared/lib/constants/navigation-data.ts` drive the pills and the command bar.
  - Order: Dashboard, Bookings, Boats, Users, Add-ons, Blog Posts, Marketing,
    Assistant; Settings is the gear.
  - The pill's label animates as a grid column (0fr → 1fr, its real width) and opens
    after a 100ms beat.
  - The logo is `/icons/logo.png`.
- **Crew and captains pages removed (2026-10-07):** they were read-only lists that
  duplicated the users list's Captains/Crew views. Making someone captain or crew is
  in the person page's ⋯ menu.

**Glass pages (2026-10-07).** The admin's newer look is frosted panels, either on the
plain admin canvas or over a page's own photo, blurred. Pages using it: the dashboard,
the boat page (with its photo), the users list and person page, and the bookings list,
calendar and booking page. The rest of admin follows.
- **Tokens** (both themes): `--glass`, `--glass-fade`, `--glass-inset`, `--glass-strong`,
  `--glass-solid`, `--glass-surface`, `--glass-border`, `--glass-highlight`,
  `--glass-shadow`, `--glass-veil`. The utilities `bg-glass`, `bg-glass-inset`,
  `bg-glass-strong`, `bg-glass-solid`, `bg-glass-surface` and `border-glass-border` map
  to them.
  - `-solid` is opaque, for sticky table headers (browsers don't blur behind table
    parts).
  - `-surface` is the exact color of a flat panel on the plain canvas. The booking
    page's Activity panel is flat (`[--glass-fade:var(--glass)]`) so its sticky day
    labels and marker rings can use it.
- **CSS utilities:** `glass-panel` (the card) and `glass-chip` (stats, pill groups).
- **Button:** `variant="glass"` on the shared button, for secondary actions.
- **Components** in `shared/admin/components/glass.tsx`:
  - `GlassPage` is the page shell. It has roomy padding and a max width, and scrolls with
    its content.
    - `backdrop` adds a photo behind the page; without it there's no photo.
    - `compact` keeps the shell's padding at full width, for list pages, the dashboard
      and the boat page. The roomier default is for detail pages (person, booking).
    - `fill` locks the page to the viewport for lists whose table scrolls inside.
  - `GlassHeader` takes leading, eyebrow, title, meta and actions, plus children for a
    full-width row underneath (the booking page's contact details).
  - `GlassPanel` and `GlassStat`.
  - Inside a `GlassPage`, `--border` and `--muted` switch to their glass versions, so
    existing rows, chips and hovers turn translucent without changes. Menus and dialogs
    render outside it and stay solid.
- **List pages:** the shared list pieces are glass on every list page:
  - `AdminDataTable`, `AdminListPagination`, `AdminListLoading` and `AdminEmptyState`.
  - `FilterSearch`, `FilterPopover`, `FilterChips`, `FilterToggle`, `SegmentedPills` and
    `SegmentedNav`. The last two are the one pill group (who to show, dates, views,
    Campaigns | Contacts), with `size="sm"` for panel headers. Gold stays the page's
    main button.

  A list page becomes a full glass page by wrapping it in `<GlassPage fill compact>`
  with a `GlassHeader` (title + the gold Add button) in the toolbar slot. See
  `admin/users/page.tsx` and `admin/bookings/page.tsx`. `CopyableText` (shared admin)
  copies an email or phone on click without opening the row.
- **Bookings board:**
  - **Type:** each row's type is a colored kind chip (`DealKindChip` in
    `deal-presentation.tsx`; inquiry slate, booking gold, term charter sky,
    marketplace teal, instant book emerald), like the role chips.
  - **Row color:** each row carries a light wash of its kind's color (the kind's
    `row` classes).
  - **Columns and controls:**
    - "New" (the last 48 hours) is a small sky chip after the customer's name.
    - There's no ⋯ column: a row opens the deal.
    - The Expense and Admin columns use the same round button: + adds an expense or
      assigns; the initials reassign.
    - The count strip is gone; the Filters popover still filters by type.
  - **Shared filters:** the admin board and the broker portal turn URL params into
    list filters with `toDealListFilters` (`features/bookings/searchParams.ts`).
    `boardConditions` in `booking.service.ts` is the one WHERE clause behind the list
    and the calendar.
- **Bookings calendar** (`?view=calendar&month=YYYY-MM`, `BookingsCalendar.tsx`): a
  custom month grid, not FullCalendar. The day cells are `CalendarGrid.tsx`, which the
  dashboard shares.
  - **Loading:** the page loads the month on the server with `listCalendarDeals`
    (board filters, broker-scoped, unpaged and bounded by the month). The helpers live
    in `lib/calendar-month.ts`.
  - **Days:** deals are kind-colored chips in boat-local time, "+N more" opens a
    popover, and a hover + adds a booking on that day. Phones show dots instead of
    chips.
  - **Removed:** the FullCalendar version and its `/api/admin/bookings/calendar-events`
    route. The boat calendar page still uses FullCalendar.
- **Other list pages:** boats, add-ons, blog posts and marketing are glass pages too.
  - Each has a title with its round gold Add button, search plus pills (boats: All,
    Listed, Hidden, Featured; add-ons: All, Active, Inactive), and colored status chips.
  - No ⋯ columns: a row opens the boat or post page, or the add-on's edit pop-up (Delete
    is inside it).
  - Boats are deleted from the boat page's ⋯ menu (`BoatActionsMenu`).
- **Booking page:** contact details are a "Customer details" panel at the top of the
  left column (`CustomerDetailsCard`: name, email and phone with copy, assigned
  admin), and turn into inputs in edit mode.
- **Role chips** have a color per role (admin gold, broker violet, owner pink, captain
  cyan, crew green, customer sky); the user found all-gray chips too gray.
---

## Data reality

| | Prod | Dev |
|---|---|---|
| Boats | 272 | 223 |
| Users | 359 | 307 |
| Bookings | 239 (94 inquiry, 63 confirmed) | 199 |
| Succeeded payments | 5 | 10 |
| Charter parties | 0 | test data only |

**Boat timezones (after the 2026-08-14 backfill):**

| Zone | Prod | Dev |
|---|---|---|
| America/New_York | 215 | 192 |
| Europe/Athens (Mykonos) | 24 | 0 |
| America/Nassau | 8 | 8 |
| America/Chicago | 7 | 7 |
| America/Santo_Domingo | 5 | 5 |
| Asia/Singapore | 1 | 1 |
| **unset** | **12** | **10** |

Unset boats fall back to America/New_York. Prod's remaining 12: 2 at La Coloma Marina
(location ambiguous) and 10 with no location label — both awaiting the owner's call.

---

## What works

- **Marketing site** — 30+ public routes in one brand voice: landing, about, careers,
  yacht club, contact, experiences ×5, services ×5, FAQ, legal, news/blog (98 posts).
- **Testimonials** — live Google reviews via Places API v1 (5.0 / 130 reviews).
- **Boat discovery** — search with map + filters, boat detail, pricing tiers, add-ons,
  availability calendar.
- **Inquiry intake** — landing general inquiry, term-charter inquiry, boat-page inquiry
  (account-gated with in-page auth modal). All land as `INQUIRY` on the board.
- **Proposal → payment → confirmation** (verified end to end): price an inquiry →
  branded proposal email → public proposal page → guest pays the deposit or in full
  (no accept step; paying is the yes) → Stripe Checkout → webhook confirms the booking
  → confirmation email → branded success page. After a deposit the same page offers
  "Pay remaining balance". Card fee: 3.99% of every card payment plus $0.99 once per
  booking (admin Settings; `app_setting.service_fee_bps` / `service_fee_fixed_cents`),
  snapshotted per booking on `booking_pricing.service_fee_bps` / `_fixed_cents`
  (migration 0062; older rows backfilled with their derived rate, no fixed part).
  deposit = deposit + deposit × rate + fixed; balance = total − paid (so the guest
  never pays more than the proposal total). Shared math in `shared/lib/utils/pricing-utils.ts`
  (`ServiceFee`, `serviceFeeOn`, `calculateBookingPriceCents`). One planner,
  `features/bookings/lib/charge-plan.ts`, prices checkout, the proposal page, the trip
  page and the Breakdown. **A paid checkout is recorded by ONE function,
  `fulfillCheckoutSession`** (`features/payments/stripe-settlement.service.ts`, Stripe's
  "fulfill orders" pattern): the webhook and the success page both call it. In one
  transaction it settles the session's rows, but only from PENDING / PROCESSING /
  CANCELLED, never a disputed or refunded row, and books what was paid for. Only the call
  that settled sends the guest email and the one team alert ("needs attention" when a
  boat couldn't be booked). A failure rolls back for Stripe's retry. Booking goes through
  `confirm-paid-booking.service.ts`: only PROPOSED → BOOKED, cancelled deals are never
  revived, a taken slot is held (in a savepoint, so the payment still lands). A held
  instant booking stays held. Open checkouts are expired (`expireOpenCheckouts`) when the
  price changes, a payment is recorded by hand, the booking is cancelled or the boat
  swapped, and a checkout the guest already completed is never reopened. The per-booking
  "allow online payment" switch is gone (column unused).
- **Boat-local charter times (input AND display)** — what an admin types is the boat's
  wall clock, never the browser's, so booking a Miami charter from anywhere stores the
  Miami hour; every surface (proposal page, emails, board, detail page) displays
  boat-local with a zone label. Verified across New York / Chicago / Nassau /
  Santo Domingo, including the no-DST Santo Domingo case.
- **Charter parties (multi-boat)** — one group, a row per boat, one proposal link, one
  Stripe session with per-boat line items, one payment row per boat, and every boat
  confirmed when it's paid (by card or recorded by hand, all-or-nothing). A boat
  cancelled out of the party drops off the guest's page, total and checkout
  (`getChargeableParty`), and takes a refund before the boats still sailing; otherwise
  refunds split by what each paid. A full refund cancels the whole party, unless the
  trip has already sailed (a goodwill refund leaves the charter and the owner's pay).
  Receipts, the success page and the guest's trip page show the party's totals
  (`getPartyMoney`). Board shows a violet "×N party" badge; detail page has a Charter
  Party card.
- **Admin** — bookings board (money columns, status emblems, filters, assignment),
  unified booking detail page, dashboard, calendar, boats/users/add-ons/
  blog/settings CRUD.
- **Admin dashboard (2026-10-07)** — `app/(protected)/admin/page.tsx`, data in
  `features/admin/dashboard.service.ts`. It's a glass page.
  - **Top block** (`DeskHero`): it sits over a fleet photo
    (`/images/boats/aerial6.jpg`). It holds the greeting, New booking, this month's
    booked value with a 12-month sparkline, and five chips: KOS revenue, Outstanding
    balances (red), Trips next 7 days, Total users, Total boats.
  - **This week and next** (`DeskCalendar`): a two-week calendar drawn with the bookings
    calendar's `CalendarGrid`, so it has the same chips and colors. Past days are faded,
    and proposals that clash with the boat's calendar are outlined red.
  - **Needs action:** a queue of everything waiting on a person, each item with a chip
    colored by area (customers, trips, system):
    - proposals the customer can't pay because the boat's calendar now conflicts (the
      same availability check the payment page runs)
    - unanswered change requests and failed Stripe events
    - trips missing a captain or carrying a balance
    - untouched leads, and proposals that are unpaid or were never sent
    - failing calendar syncs
  - **Activity** (money only; a row opens the deal) runs the full height on the right.
- **Marketing email (2026-10-07)** — `/admin/marketing`, code in `features/marketing/`,
  admins only (`marketing:send`).
  - **Contacts** (`marketing_contact`) are separate from accounts: an email, a name, the
    list it first came from, and unsubscribed or not. Accounts with "marketing emails" on
    and customers from booked trips are added automatically (`refreshAutomaticContacts`).
    Other lists come in by CSV: one list per file, typos fixed, and spam, invalid
    addresses, repeats and under-18s dropped (`lib/contact-import.ts`).
  - **Resend** holds the sending copy. Each contact sits in "KOS · Everyone" plus its
    list's segment. Changed rows (`synced_at` null) are pushed by the Sync button and
    hourly (`/api/cron/marketing-sync`), at about 8 requests a second.
  - **Campaigns** (`marketing_campaign`) are written in admin, previewed live, test-sent,
    then sent or scheduled as a Resend broadcast to a segment. The send is blocked until
    every change has synced (so nobody who unsubscribed gets it) and the mailing address
    (in `app_setting`) is set.
  - **Unsubscribes** go through Resend's own link and preference page. Its webhook
    (`/api/webhook/resend`: contact.updated, contact.deleted, email.complained, signed with
    `RESEND_WEBHOOK_SECRET`) marks the contact unsubscribed and turns marketing off on any
    linked account. Turning it off in account settings does the same in reverse.
  - **Outside production**, only `…@resend.dev` test addresses are pushed, into "[test]"
    segments: the dev database holds copies of real people.
  - **Needs:** Resend's paid marketing plan. The free plan allows 1,000 contacts and 3
    segments.
- **Auth (Better Auth, 2026-10)** — one module in `shared/lib/auth/` (config, roles,
  browser client); server code checks access only through `shared/lib/utils/auth-utils.ts`.
  Email/password (bcrypt), Google (links to an existing account only once its email is
  verified), and the booking flow's texted code (a server-only plugin). Sessions live in
  the `session` table (revocable; role changes apply on the next request); sign-in
  methods in `account`; rate limits in `rate_limit`. Verify email, forgot/reset password,
  confirmed email change, connect/disconnect Google and sign out other devices are in
  Account settings. Guest checkout throughout.
- **Roles** — `user.role`, comma-separated: admin, broker, captain, crew, customer.
  Permissions in `shared/lib/auth/permissions.ts` (Better Auth access control). Admins set
  admin/broker on the person's page; captain/crew come from their promotion flows. Boat
  owners are not a role: they're members of an owner account (below); `session.user.isOwner`
  means "belongs to at least one".
- **Owner accounts (2026-10-16, migrations 0074–0075)** — `owner_account` is who a boat
  belongs to and who KOS pays: one person or a business, and not a login. People join it
  through `owner_account_member` as **Owner** (everything, money included, invites people)
  or **Manager** (boats, calendar and charters, no money). `boat.owner_account_id`
  replaces `boat.owner_id`; each booking records its boat's account (`booking.owner_account_id`)
  so history stays put when a boat changes owners. **KOS Yachts** is the house account
  (`is_house`) holding every boat whose owner isn't set up; 0074 put all staff-held boats
  there and gave every other owner an account in their name. Admins manage owners at
  `/admin/owners` (create one before its owner has a login, move boats in with or without
  their past charters, invite people, edit contact details and Zelle, pay them).
  Invites are emailed links
  (`/owner-invite/<token>`, 14 days, token stored hashed) that need a login with the invited
  email. Code: `features/owner-accounts/` (one access check: the boat's account must be one
  the person is in). Own tables, not Better Auth's organization plugin, because KOS
  creates accounts nobody has joined yet and admins invite into accounts they aren't in.
- **Owner payouts (2026-10-16, part of migration 0074)** — guests pay KOS; KOS pays each
  owner per charter once the trip is over. What's owed = the charter's OWNER_PAYOUT
  expense lines; every payment is an `owner_payout` row (STRIPE or ZELLE; PENDING / PAID /
  FAILED), and `booking_ops.sent_to_owner_cents` is kept equal to the PAID ones (nothing
  else writes it). Owners choose how they're paid on Earnings → "How KOS pays you":
  **direct deposit** (a Stripe Connect Express account they set up on Stripe's site; KOS
  never sees bank or tax details; `owner_account.stripe_account_id`, readiness synced on
  return, on "Check with Stripe" and by Stripe's `account.updated` webhook) or **Zelle**
  (an email or US phone). **Direct deposit splits at payment (2026-10-16, migration
  0078)**: when a guest's card payment settles (webhook or success page,
  `splitGuestPayments`), the owner's share of it (their payout times the share of the
  charter now paid, less what already moved) is transferred into their Stripe account
  with `source_transaction` = the guest's charge, and held there (`HELD`; their Stripe
  account is on manual payouts, set at creation or by the sync). The daily cron
  (`/api/cron/owner-payouts`, 15:00 UTC, `runDailyPayouts`) handles charters that ended
  at least 24 hours before (`AUTO_PAYOUT_DELAY_HOURS`): it makes up anything guests
  didn't pay by card from KOS's balance, **only for charters that ended after the owner
  switched to direct deposit** (`owner_account.direct_deposit_since`, migration 0080;
  older ones show Record Zelle, since the ledger only started 2026-10-16 and earlier
  charters were paid outside it). It pulls back the excess if the payout went down (and
  releases nothing for that charter if Stripe refuses), then releases what's held to the
  owner's bank, one Stripe payout per owner per run (`PAID`, `stripe_payout_id`), and
  emails them. A failed bank deposit (`payout.failed`) puts its rows back to HELD, so the
  next run deposits them again. Held money for an owner Stripe has paused is reported to
  the team every run. Cancelling a charter (`bookingStatusService.cancel`) reverses
  whatever is still held (`REVERSED`), and so does moving a charter to another owner (a
  boat swap, or boats moved with their charters: `reclaimFromPreviousOwners`; the swap
  also sets `booking.owner_account_id` and replaces the old boat's default owner rate).
  Stripe can refuse while the card payment is still settling, so the daily run retries,
  and the team is alerted about money already released. Held and in-flight money counts
  only for the charter's current owner; PAID counts whoever got it (a charter is paid
  once). Every Stripe step writes the row first (PENDING; one per guest payment, one in
  flight per charter), and a transfer row is only written while that much is still
  uncovered (checked in the same statement), so two runs at once send it once; a release
  is keyed on its rows as they stand and looked up on Stripe first. Rows stuck PENDING
  for 30 minutes are settled from what Stripe actually did. KOS's own Stripe payouts can
  stay automatic. **Zelle stays manual**: the team sends it from the bank
  app and clicks Record Zelle on the owner's page (`/admin/owners/<id>` → Payouts;
  removable if recorded by mistake). The owner's Owners get an email for every payout
  (off-production, only `@resend.dev` addresses are mailed; the rest are logged).
  `/admin/owners` shows "Owed now" per owner. Code: `owner-payouts.service.ts` / `.data.ts`.
  Charters already paid before this shipped show as due once: record them as Zelle with
  the email box unticked.
- **Admin people (`/admin/users`, 2026-10)** — list with role views; **Add user** is a
  right-hand sheet (`?newUser=true`, also in the header's + menu) that creates the account
  with no password and emails a set-password link. Finishing that link marks the email
  verified (`emailAndPassword.onPasswordReset`). The person's page edits each row in
  place (the shared `shared/components/EditableField.tsx`). Its ⋯ menu covers:
  password email, make captain or crew, deactivate (a Better Auth ban: signed out, can't
  sign in, history kept), and delete permanently, offered only when nothing references
  them. An admin changing someone's email or phone clears its verified flag (a new email
  gets a confirmation link).
- **Broker portal (`/brokers`, 2026-10)** — the admin shell and deal screens, limited to
  deals assigned to the broker. Every deal action checks
  `features/bookings/lib/deal-access.ts`; brokers never see company costs/margin,
  payment recording, refunds, reassignment, settings or users.
- **Payment received, then the team confirms (2026-10-17, migration 0079)** — per Luke:
  a guest's payment (card, instant book or a recorded manual payment) sends "Payment
  received — our team will reach out with your confirmation" (`sendPaymentReceivedEmail`);
  the success page and proposal page say the same. The booking still becomes BOOKED at
  payment, so the calendar is locked. Until an admin clicks **Confirm booking** on the
  booking page (`confirmDeal`: stamps `booking.confirmed_at` for the whole party and
  emails the confirmation, `sendBookingConfirmationEmail`), it's in the bell as "Needs
  confirmation" and the guest's trip reads "Payment received". The ⋯ menu offers
  "Resend confirmation" afterwards. Branding everywhere is "KOS Yachts"; legal text and
  the copyright line say "Kings of the Sea Management LLC".
- **Owner portal (`/owner`, redesigned 2026-10-08)** — the admin glass theme (the layout
  carries `data-admin-theme`). Glass header: logo, "Owner portal" with the owner account's
  name (a switcher for people in several), pill tabs (Overview / My boats / Charters, plus
  Earnings and Team for the Owner role) and an "Exit" pill back to `/profile`. Overview: a
  hero over the owner's boat photo (earned this year, owed, paid, next charter, booked
  ahead; Managers get charters ahead, completed, hours and 30-day occupancy instead), the
  next charters, a "Needs attention" list (drafts, changes requested, hidden, under 5
  photos, insurance due in 45 days; `owner-insights.ts`), the fleet, and a boat × 28-day
  outlook. Earnings (Owners only): 12 months back + 3 ahead, by boat, "How KOS pays you",
  and a month-by-month statement. Team (Owners only): people and invites. `owner.data.ts`
  leaves every money figure out for Managers. Owners never see guest details or what the
  guest paid. Payout figures = OWNER_PAYOUT expense lines and the payout ledger above;
  "Owed to you" counts trips that are over.
- **List your boat (DRAFT, 2026-10-08, migration 0071)** — `/list-your-boat` is a public
  marketing page with an earnings estimate from live boats' prices; `/list-your-boat/start`
  takes the first details before sign-up; the 8-step flow lives at
  `/list-your-boat/<boatId>/<step>` (`app/(listing)`, `features/owner-listing/`). Starting
  a listing puts it under an owner account where the person is an Owner (a new one in their
  name the first time). Boats carry `managed_by` (KOS | OWNER) and
  `listing_status` (DRAFT → IN_REVIEW → CHANGES_REQUESTED / APPROVED); a CHECK keeps
  unapproved boats hidden. Admins approve or send back at `/admin/boats/review`. Owners
  edit only `managed_by = OWNER` boats. **Pricing is a net rate (Luke, 2026-10)**: the
  owner enters what they earn per trip length (`boat_pricing_tier.owner_payout_cents`);
  the guest price is that plus the boat's markup (`boat.markup_percent`, set in review,
  default 15%), rounded up to $5 (`guestPriceFor` in `listing.constants.ts`). Changing the
  markup in review re-prices every trip. Admins can also set an owner's rate per tier in
  the boat editor (for KOS-managed boats). When a charter is booked (`markBooked`, or an
  instant book), the rate for its trip length is copied onto it as the OWNER_PAYOUT line
  (`lockOwnerPayout`), unless the trip isn't that length (custom and multi-day quotes are
  entered by hand). No owner/admin emails or date blocking yet.
- **Boat makes & models (2026-10-13, migrations 0072–0073)** — `boat_make` (name, unique
  slug) and `boat_model` (per make, unique slug within the make). `boat.make_id` /
  `boat.model_id` replace the old free-text columns; a composite FK
  `(make_id, model_id) → boat_model(make_id, id)` means a model always belongs to the
  boat's make. 0072 seeded 180 makes and linked every existing boat (spellings like
  "SeaRay" / "Azimut Yachts" folded in, boat types like "Cruiser" dropped, swapped
  make/model fixed). The pickers (`features/boat-catalog/components/CatalogPicker.tsx`)
  list the whole catalog. In the admin boat form an unlisted name shows "Add" and is
  created when the boat saves; owners can't add, they pick "Other", which stores no
  make/model, and KOS sets it in the boat editor when reviewing the listing. No review
  queue: names match on `boat-catalog.keys.ts` ("Azimut Yachts" finds Azimut).

- **Customer profile (`/profile`, rebuilt 2026-09-16)** — site header + left rail (identity
  card, stacked nav, "Your roles": Admin / Owner portal / Broker portal / Captain dashboard,
  matching the site user menu, which is also the only way into admin from the site). Overview: to-do cards (proposal to
  review, payment due, missing phone/photo), next-trip hero with countdown, other upcoming
  trips, past trips ("My trips"), latest blog posts as cards. Trips: "Upcoming" reservation
  cards + "Past" tiles, one shared elevation style (`features/profile/components/surface.ts`); trip detail with boat-local times, payment card, customer-scoped Pay (only while
  nothing is paid — checkout can't charge a remainder), proposal link, Stripe portal.
  Settings: inline row editing, photo upload, notification preferences (real columns),
  change password (email accounts), sign out. Owner/captain pages show real fleet /
  assignment data. Favorites page removed (no favorites table; boat-card heart is
  local-only state). All code in `features/profile/` — no React Query, no `/api/users/profile`.

---

## What's broken or incomplete

**🟡 12 prod boats still have no timezone** (2 "La Coloma Marina", 10 with no location
label) and so fall back to America/New_York. Needs the owner to say where they are;
then set each boat's timezone in the admin boat editor.

**🟠 Boat-page inquiry sends no acknowledgment email.** Only general + term-charter do.

**🟢 SMS.** Proposal / payment-link texts go out through Twilio (on create and on
resend); OTP too. GoHighLevel is disconnected (2026-09-04), so Twilio is the only
SMS sender and the "two phone numbers" problem is gone with it.

**🟡 Party editing incomplete.** Can't add/remove a boat after creation; group name is
auto-generated and not editable.

**🟡 Google Maps loads via `window.google` polling** instead of a proper provider.

**Not built:** contract e-signature, Google Calendar push to captains, QuickBooks sync,
customer-submitted reviews (the `review` table is empty since
migration 0067; homepage testimonials come from Google).

**Tech debt:** lint shows set-state-in-effect errors in FilterModal and VisGLSearchMap
(PaymentSuccessClient's was fixed 2026-10-16), plus React Compiler / `<img>` warnings.

**Dependencies (2026-10-06):** Next 16.3.8; `npm audit --omit=dev` shows no runtime
issues. What remains is build/dev tooling: next-sitemap's glob dependency (gone once the
sitemap moves to a built-in `app/sitemap.ts`) and drizzle-kit/esbuild (local only; npm's
"fix" is a breaking downgrade).

---

## Business rules worth knowing

- **Revenue = GMV − owner payout.** Fuel/crew/dockage expense lines are tracked but do
  NOT reduce KOS revenue (see `shared/lib/utils/ops-revenue.ts`). Deliberate; matches the
  team's spreadsheet. Change it knowingly or not at all.
- **GMV is derived server-side per boat** (`pricing total − card fee`). The client cannot
  submit a GMV. Party financials are per booking, never pooled onto the lead.
- **Payments (Stripe).** The webhook (`features/payments/stripe-settlement.service.ts`)
  logs every event in `stripe_event` and claims it before handling, so repeats and
  retries are handled once; events from the other mode (test vs live) are logged and
  ignored. Live keys only when `VERCEL_ENV=production` (previews use test keys; a live
  key elsewhere throws). Checkout books a boat only when `payment_status` isn't
  `unpaid`; bank debits book on `async_payment_succeeded`.
- **Net paid = succeeded payments − succeeded refunds** (`netPaidCentsSql` /
  `netPaidCents` in `features/payments/payment.service.ts`) — the one definition the
  board, filters, detail page, customer trips, proposal page and charge planning use.
  A partial refund raises the balance; when a refund is really a discount, lower the
  price too. Refunds are issued in the Stripe Dashboard and synced from Stripe's own
  refund list: one REFUND row per Stripe refund per boat (`stripe_refund_id` +
  `refunded_payment_id`, unique). Disputes move the charge to CHARGEBACK (not paid)
  until won, and alert the team with the evidence deadline.
- **Instant Book** writes booking + pricing + history + payment in one transaction;
  the booking's unique `stripe_checkout_session_id` stops the webhook and the success
  page from both creating it.
- **Emails** all render from one shared brand shell (logo header, photo backdrop,
  contact@kosyachts.com footer) in `shared/lib/services/email.service.ts`.

---

## Before deploying

1. Set `ADMIN_ALERT_EMAIL` in Vercel (comma-separated) — the team-alert inbox. Falls
   back to contact@kosyachts.com when unset.
2. The Stripe webhook (`https://www.kosyachts.com/api/webhook/stripe`, exact URL — the
   apex domain redirects, and Stripe counts a redirect as a failed delivery) must be
   subscribed to: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`,
   `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`,
   `charge.dispute.closed`. **Refunds and disputes only arrive via webhook**; the
   success-page verify covers checkout only.
3. Set timezones on the last 12 boats (2 La Coloma, 10 unlabelled) once their
   locations are known.
4. **Migrations 0071–0073 go out in two deploys.** 0073 drops `boat.make` / `boat.model`,
   which the live code reads until the new code is out, and `db:migrate:*` runs every
   pending migration. So: (1) commit without 0073 (its .sql, `meta/0073_snapshot.json`
   and its `_journal.json` entry), run `db:migrate:prod` (0071 + 0072: catalog added and
   backfilled, old columns kept), deploy; (2) commit 0073 and run `db:migrate:prod`. 0073
   raises and drops nothing if any boat would lose its make or model. 0071 is the
   owner-listing draft; ship it only once that's signed off.
5. **Migrations 0074–0075 (owner accounts) also go out in two deploys**, the same way:
   run 0074 (accounts added and filled, `boat.owner_id` made optional, nothing dropped),
   deploy the code, then add and run 0075 (drops `boat.owner_id`, `booking.boat_owner_id`,
   `owner_profile` and the "owner" role; it first links anything the old code saved in
   between, and refuses to drop anything if a boat would be left without an owner).
   0074 also adds the owner payout ledger and the direct deposit / Zelle columns.
6. **Stripe Connect for owner direct deposit.** In the Stripe Dashboard (test mode first,
   then live): Connect must be on with Express accounts allowed (test mode already works
   on dev), the platform profile filled in, and Connect branding set (name, icon, color),
   since owners see it on Stripe's setup pages. Decide 1099 tax forms (Connect → Tax
   forms) before the first live payouts. KOS's own payout schedule can stay automatic:
   owners' shares move to their Stripe accounts when guests pay (only money guests paid
   another way comes from KOS's balance; the Owners page says how much to keep). Add a
   second webhook endpoint at the same URL
   (`/api/webhook/stripe`) listening to **Connected accounts** events `account.updated`,
   `account.application.deauthorized` and `payout.failed`, and put its signing secret in
   `STRIPE_LIVE_CONNECT_WEBHOOK_SECRET` (test mode: `STRIPE_CONNECT_WEBHOOK_SECRET`).
7. **Migrations 0076–0077.** 0076 (`boat.markup_percent`) is additive: run it before the
   code that reads it. 0077 drops schema nothing reads (two dead tables, about 35 dead
   columns; old admin notes are copied into the activity log first): add it only after
   that code is live, like 0075.
8. **Migration 0078 (owner payout holds)** is additive (HELD / REVERSED statuses,
   `owner_payout.payment_id`, `reversed_cents`, `stripe_payout_id`): run it before the
   code that reads it.
9. **Migration 0079 (booking confirmation)** is additive (`booking.confirmed_at`,
   `confirmed_by_user_id`) and marks every booking already BOOKED / COMPLETED as
   confirmed. Run it before the code that reads it. Check `RESEND_FROM_NAME` in Vercel:
   if it's set to the old "Kings Of The Sea Yachts", change it to "KOS Yachts".
10. **Migration 0080 (direct deposit since)** is additive
   (`owner_account.direct_deposit_since`) and starts every owner already on direct
   deposit from the day it runs. Run it before the code that reads it, and before any
   owner finishes live direct deposit setup: the daily run already on prod has no start
   date and would send KOS's money for every past charter with an owner payout line.
11. **Migration 0081 (past trips complete)** changes data, once: every BOOKED trip that's
   over becomes COMPLETED (with a history row each), and the owner of every completed
   charter before `PAYOUTS_TRACKED_FROM` (2026-10-22, `owner-accounts.constants.ts`) is
   recorded as paid (`booking_ops.sent_to_owner_cents`), since those were all sailed and
   paid outside the app. Run it with the code that has the cutoff.
12. **The database connection is a `pg` pool** (`database/db.ts`, packages `pg` and
   `@vercel/functions`), which needs **Fluid compute on** for the Vercel project
   (Settings → Functions; turned on 2026-10-21). `DATABASE_URL` stays Neon's pooled string.

**Money semantics (fixed 2026-08-19):** `booking_ops.expense_cents` aggregates
ALL expense lines (owner payout + fuel/crew/dockage), so REV = GMV − every
cost. Effective GMV falls back to quote total − service fee (fee-exclusive)
on revenue/GMV surfaces; client-balance surfaces keep the fee-inclusive total
because that's what the client owes.

**Prod data reset (2026-08-19):** 227 test-era bookings (created before
2026-07-15) + 15 test/orphaned payment rows deleted ahead of the go-live;
14 real bookings kept. Backup tables were dropped 2026-09-07 on the
owner's call — history starts at the mid-July real-era rows, period. The legacy
REQUEST flow is retired end to end (producer, approve/deny, emails); its two
real stranded customers (Conor Horrigan, Jason Vonick) were converted to
INQUIRY and need human follow-up. Deal language: INVOICE_SENT split into
PROPOSAL_SENT / ACCEPTED — pipeline reads Inquiry → Contacted → Proposal
sent → Accepted → Partial payment → Payment complete → Completed.

**KOS Command — admin AI assistant (2026-09):** `/admin/assistant`, route
`app/api/admin/assistant`, tools in `features/admin/assistant/tools.ts`.
Vercel AI SDK v7 + `@ai-sdk/anthropic` + Claude Opus 5, streaming, read-only:
six tools that wrap the existing admin service layer (search/detail/revenue/
departures/action queue/fleet). Admin-gated like every server action; the
model never touches the DB. `maxOutputTokens` is capped at 4096 on purpose —
Anthropic pre-authorizes credit against max_tokens, and the SDK default (128K)
trips small balances. Requires `ANTHROPIC_API_KEY` (Vercel env + .env.local).
Phase 2 (write actions behind confirmation) not started; when it is, treat
customer-supplied text in tool results as untrusted (prompt injection).

**Money model (2026-09-02):** `features/bookings/lib/booking-money.ts` is the ONE
place for money math — `customerMoney()` (subtotal / card fee / effective total /
paid / balance / status, plus the booking's fee snapshot) and `dealEconomics()` (GMV /
expenses / revenue). GMV left empty follows the price (only a manual override is
stored; 0063 cleared copies that went stale), and the board computes revenue live. `booking_pricing.service_fee_waived` (migration 0059, applied dev +
prod) marks off-card payments: the fee stays stored, the effective total drops it,
so a Zelle payer reads "Paid" instead of owing the card fee forever. Stripe checkout
refuses a waived booking (collect manually or un-waive). Booking page: the
ProposalPanel (customer's exact breakdown + online-payment switch + send
email/text + copy link) sits above Activity; DealEconomicsCard holds GMV/
expenses/revenue + payment ledger + Record payment (method picker, fee-waive).
Manual payments record method in `payment_method_detail`.

**Admin-flow cleanup (2026-09-04)** — first pass before handing the admin to the team:
- **GoHighLevel removed entirely.** Service deleted, every webhook call gone
  (3 web intakes, instant booking). Nothing syncs to GHL any more.
- **Team alert emails** (`sendAdminAlertEmail` in email.service, `alertTeam` in
  `features/bookings/lib/team-alerts.ts`) to `ADMIN_ALERT_EMAIL` on: new inquiry
  (home/contact, term charter, boat page, marketplace), customer requested changes,
  proposal accepted (only on a real DRAFT→APPROVED flip), payment received (checkout
  webhook, invoice, verify fallback), instant booking created (loud when it landed on a
  conflicting slot). Plain internal template, "Open in admin" deep link, never throws.
- **Availability gate at proposal creation.** `createBookings` resolves every boat's
  window and asserts it against APPROVED/CONFIRMED bookings, owner blocks and external
  calendars BEFORE any write (no transactions), with a per-boat message. Same gate in
  `addBoatToParty`. A proposal can no longer be sent for a sold slot.
- **Contact details editable** at every stage: ⋯ → "Edit contact details" (name /
  email / phone, audited through the single-field update). Phone can be corrected but
  not blanked.
- **Boat swap keeps add-ons in the total** (`applyBoatIdChange` passed 0 add-on cents
  and silently dropped them).
- **Proposal sends on create are awaited**; the composer toast says which channel
  failed and the timeline logs it. Copy no longer calls an unsent booking a "draft".
- **Status follows the money on off-card payments.** Recording a Zelle/wire/cash
  payment on a DRAFT proposal checks the slot, then moves it to APPROVED (calendar
  blocked); paid in full moves it to CONFIRMED and sends the customer confirmation.
  Before this a Zelle-paid trip stayed DRAFT forever — never blocking the calendar,
  never completable. Interim until the status-vocabulary rebuild.
- **Board row "Delete" removed** (it was a hard delete on any status, orphaning payment
  rows). Archive / Cancel / Mark lost are the parking verbs. Dead hook, action and
  `bookingService.deleteBooking` deleted.
- **Contract readiness dropped** from trip-readiness, the board emblem and the list
  type — nothing could ever set `booking_ops.contract_signed`, so every trip showed a
  permanent "Contract" gap. Column stays in the DB for when e-signature exists.
- Still open (agreed direction, not built yet): admin "mark booked" verb + status
  vocabulary rebuild (retire DRAFT / PENDING / accept-vs-confirm), price editing after
  creation, contact-only "save as inquiry", customer vs user model, customer lifecycle
  emails.

**Status vocabulary rebuild (2026-09-04, migration 0060 — NOT YET APPLIED to dev or
prod):** stored statuses are now INQUIRY / PROPOSED / BOOKED / COMPLETED / CANCELLED.
DRAFT and PENDING became PROPOSED; APPROVED and CONFIRMED became BOOKED; the
no-overlap constraint fires on BOOKED only; `booking_status_history` remapped too.
Code is already on the new words, so **apply 0060 to dev before running the app, then
to prod before deploying** (`npm run db:migrate:dev` / `:prod`; pre/post-flight queries
are in the file). Derived pipeline: Inquiry → Contacted → Proposal → Booked → Paid →
Completed. One "booked" verb everywhere (`bookingStatusService.markBooked`): the
customer paying on their link, an admin's ⋯ → "Mark as booked" (checks the slot, books
the whole party), or a recorded payment. Old event payloads still carry the old words; the
timeline reads them through `canonicalBookingStatus` in `deal-status.ts` — the ONLY
place the retired names exist. "Draft" is gone from code and copy: the public link is
`/bookings/proposal/[token]` (`/bookings/draft/…` permanently redirects for links
already in customers' inboxes); components live in `features/bookings/components/
proposal/`, actions in `actions/proposal.actions.ts`, email is `sendProposalEmail`.
Instant-book overlap holds (paid, but the slot sold during checkout) land as PROPOSED
with the warning note + team alert instead of the retired PENDING.

**Agent commissions:** built 2026-09-30, then removed before launch (2026-10-02) to be
redesigned later. Migration 0061 added the columns; 0063 drops them. The four
spreadsheet-era columns on `booking_ops` (`agent_code`, `commission_agent_cents`,
`commission_kos_cents`, `commission_cents`) still exist with whatever was imported, are
read by nothing, and can be dropped once that data is confirmed unneeded.

**Booking page layout (2026-09-04, round 4):** `/admin/bookings/[id]` is one template
for every stage. Left column: header (booking number, name + colored kind chip, a
"Created X ago" line, [primary verb][Edit trip][⋯] on the right, stage-aware
headline money, and a full-width, left-flush contact row underneath: Email · Phone ·
**Assigned to** on one line),
then ONE Trip details card (row 1 Boat · Captain · Crew with live assignment controls;
row 2 From · To; row 3 Passengers · Captain needed · Pickup · Drop-off), then
Revenue (charter value · expenses · KOS keeps), then Charter
party when applicable. Right column: Breakdown, read-only (Charter lines → Add-ons →
subtotal / card fee / total → paid / balance → deposit option; Add expense + Record
payment in its header) with "Send to customer" at its bottom:
Email / Text checkboxes, Send proposal / Send update / Resend payment link, Copy link,
and an "N changes not sent yet" note after edits. No proposal dialog anymore. It sits
above the sticky Activity rail. Completed payments
(SUCCEEDED only, refunds included) are merged into Activity as "Payment $X" / "Deposit
$X" with a Stripe link for card payments; pending/failed attempts are not shown. "Edit
trip" (2026-09-30) turns the Trip details card into the whole form, laid out like the
new-booking form (`TripEditor`): boat & time, guests & logistics, pricing (tier or
custom, captain, cleaning, deposit), add-ons, live total, then a full-width "Add boat"
button that adds charter-party boats inline (the ⋯ menu no longer has it). The
header's contact row also becomes inputs; "Done" saves everything in one order: boat
swap → trip fields → pricing → party shift → new boats, then the admin sends from the
Breakdown. Inquiries show the same header
("Edit contact"), "Trip details · Requested", and Finances with the estimate. No status
stepper or status chip on the page, by Aidan's call.
