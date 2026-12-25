# KOS Yachts data model (target)

_Status: **Superseded by `docs/SCHEMA.md`** (2026-11-04). This was the draft for sign-off
(2026-10-21) that the rebuild was built from. The schema as built, with every column, list
and check, is `docs/SCHEMA.md` and the files in `database/schema/`; where this file and
those disagree, they're right. It's kept for the reasoning behind the records._

_Original status: **DRAFT for sign-off** (2026-10-21). It follows `docs/BUSINESS-RULES.md`:
what the database stores, and why. How the code is organized comes next, in
`docs/ARCHITECTURE.md`. The names here are working names._

## The short version
- A **customer** asks questions (**inquiries**) and books **trips**.
- A trip has:
  - one or more **trip boats**, each with its time, captain and owner pay
  - a list of **price lines**
  - its **payments** and **refunds**
- Each **boat** belongs to an **owner** and has **rates**. It also has one calendar of
  **busy times**, which the database guards.
- **Owner payouts** record every payment to an owner, for each boat on each trip.
- **Commissions** record what a broker earns on a trip, out of KOS's revenue. They get
  built in a later phase.
- Totals, what's paid, what's owed and margins are all worked out from those records.
  None of them is stored twice.

## The picture

```mermaid
erDiagram
  CUSTOMER ||--o{ INQUIRY : asks
  CUSTOMER ||--o{ TRIP : "books and pays for"
  ACCOUNT |o--o| CUSTOMER : "signs in as"
  INQUIRY |o--o| TRIP : "can turn into"
  INQUIRY ||--o{ EVENT : history
  TRIP ||--|{ TRIP_BOAT : "has one or more"
  TRIP ||--|{ TRIP_LINE : "is priced by"
  TRIP ||--o{ TRIP_COST : "costs KOS"
  TRIP ||--o{ EVENT : history
  TRIP ||--o{ PAYMENT : "is paid by"
  PAYMENT ||--o{ REFUND : "can be refunded by"
  PAYMENT ||--o{ DISPUTE : "can be disputed by"
  REGION ||--o{ BOAT : "contains"
  OWNER ||--o{ BOAT : owns
  BOAT ||--o{ BOAT_RATE : "is priced by"
  BOAT ||--o{ BUSY_TIME : "is busy during"
  BOAT ||--o{ IMPORTED_BOOKING : "is booked elsewhere"
  BOAT ||--o{ TRIP_BOAT : "sails as"
  TRIP_BOAT |o--o| BUSY_TIME : holds
  TRIP_BOAT }o--o| CAPTAIN : "is run by"
  TRIP_BOAT ||--o{ OWNER_PAYOUT : "pays its owner by"
  OWNER ||--o{ OWNER_PAYOUT : receives
  TRIP ||--o{ COMMISSION : "credits brokers with"
  BROKER ||--o{ COMMISSION : earns
  ACCOUNT |o--o| BROKER : "can be"
  ADD_ON |o--o{ TRIP_LINE : "is sold as"
  ACCOUNT ||--o| CAPTAIN : "can be"
  ACCOUNT }o--o{ OWNER : "can run (portal)"
```

## Trip stages

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Requested: guest request, or a staff draft
  [*] --> Quoted: staff send a trip
  [*] --> Reserved: Instant Book, once paid
  Requested --> Quoted: staff price it and send the link
  Requested --> Lost
  Quoted --> Reserved: deposit or full price paid
  Quoted --> Lost: declined, no answer, date sold
  Reserved --> Confirmed: owner and captain confirmed for every boat
  Confirmed --> Reserved: boat or time changed
  Reserved --> Completed: the trip ends
  Confirmed --> Completed: the trip ends
  Reserved --> Cancelled
  Confirmed --> Cancelled
```

Payment is a separate track. It's worked out from the payments (see "Worked out in one
place").

## Where the money goes

```mermaid
flowchart LR
  G([Guest]) -->|"card or bank debit, through Stripe"| K[KOS]
  G -.->|"Zelle, cash, check or wire, recorded by staff"| K
  G -.->|"optional tip, straight to the crew by Zelle or Venmo"| C([Captains and crew])
  K -->|"owner pay, the day after the trip: direct deposit or Zelle"| O([Owner])
  K -->|"captain pay, through payroll"| C
  K -->|"add-on costs, paid outside the app"| V([Vendors])
  K -->|"what's left: margin and the service fee"| R([KOS revenue])
  R -->|"commission, when a broker brought or worked the deal"| B([Broker])
  R -->|"the rest"| KK([What KOS keeps])
```

## The records

### People

| Record | What it holds | Today |
|---|---|---|
| **customer** (new) | Name, email, phone, company, notes. Marketing email and SMS consent, with when and how each was given. Where they came from. Their account, if they have one. | Copied onto every booking (`customer_name`, `customer_email`, `customer_phone`). The marketing list is a separate table, `marketing_contact`. |
| **account** (`user`, kept) | The login, with a list of roles (admin, broker, captain, crew, customer), so one person can hold several. | Roles are already a comma-separated list (Better Auth's admin plugin), but staff can only be given admin or broker. |
| **broker** (new) | Someone who brings deals or works them, on the KOS team or outside. Contact details, a default commission %, how they're paid (Zelle or direct deposit), their Stripe account, and their login if they have one. | Brokers are logins with the broker role. The old spreadsheet agent columns sit unused in `booking_ops`. |
| **owner** (`owner_account`, kept) | A person or company: contact details, how they're paid (direct deposit or Zelle), their Stripe account, notes. Portal logins come through members and invites, and are optional. KOS's own record holds only its 2 boats. | Same table, but KOS's record also holds boats whose real owner isn't set up |
| **captain** (`captain_profile`, kept) | A KOS captain or crew member: license type, number and expiry, status, default cost | Exists, but captains can't be activated (a bug) |

### Boats

| Record | What it holds | Today |
|---|---|---|
| **boat** (kept) | Its owner and region, plus the boat's settings: who runs it (KOS or the owner), legal passenger limit, KOS margin %, Instant Book, turnaround, minimum hours, advance notice, operating hours, cleaning fee, insurance expiry, cancellation policy text. Also the listing details. Money in cents. | Money is in dollars. Only self-listed boats have a margin. A "security deposit" field is really the first payment (it goes away). Operating hours are fixed in the browser. |
| **region** (new) | Each area KOS charters in, added by staff: its name, time zone, the months its boats go out, and whether it's switched on | A time zone on each boat |
| **boat rate** (`boat_pricing_tier`, reshaped) | A length (in hours or days), the owner's net and the guest price, all in cents | Hours only, and the guest price is in dollars |
| **add-on** and **boat add-on** (kept) | The catalog and each boat's prices, plus what each add-on costs KOS and who the vendor is | No cost or vendor |
| **busy time** (new) | One row for each period a boat is busy (see the list below) | Spread over 3 places (see below), and the database guards only booked bookings |
| **calendar feed** (`boat_external_calendar`, kept) | Each imported calendar (iCal), and when it last synced | Same |
| **imported booking** (`boat_external_calendar_event`, kept) | The owner's bookings on other platforms, from those calendars | Same, but nothing checks them against KOS trips when a payment lands, and clashes aren't flagged |

**Busy time** in more detail. Each row holds:
- the kind: a trip, a quote hold, a checkout hold, a bank payment that's still clearing,
  owner use, maintenance or weather
- the start, and the end plus the boat's turnaround (padding only the end, so two rows
  never double the gap)
- the trip boat it's for (trips and holds)
- when it expires, for holds
- who added it

A trip boat has one busy-time row, whose kind changes as the trip moves on (quote hold,
then trip). That way a trip can never clash with its own hold.

An Instant Book trip is created when checkout starts, so its checkout hold belongs to it
too. No one sees the trip until it's paid, and it's deleted if the checkout expires.
That gives Instant Book the same payment path as every other trip.

Bookings imported from other platforms aren't busy-time rows. They stay in their own
table and are checked when a trip is booked. KOS can't stop them from happening, so a
clash is flagged to staff rather than rejected.

Today this lives in 3 places: `boat_blocking` (nothing writes to it),
`boat_external_calendar_event`, and the booked bookings themselves.

### Sales

| Record | What it holds | Today |
|---|---|---|
| **inquiry** (new) | The customer, their message, and what they asked about (dates, guests, occasion, boats, budget). The source, the assigned staff member, the status (New, Replied, Converted, Closed), the first reply time, the trip it became, and why it closed. | `booking` rows in the INQUIRY status. Marketplace emails stay in `inbound_email`, now pointing at the inquiry. |
| **trip** (new) | See the list below | Spread over `booking`, `booking_group`, `booking_pricing` and `booking_ops` |
| **trip boat** (new) | One boat on a trip: the boat, its owner at the time, the start and end (hours to weeks), the guest count, the captain and any extra crew, the owner's confirmation (who, when, a note), owner pay, captain cost, and whether it was dropped from the trip | Each `booking` row is one boat. Owner pay is an OWNER_PAYOUT expense line, and the captain is on the booking. |
| **trip line** (new) | One price line: charter, cleaning, add-on, service fee, discount, refund credit (when a refund lowers the price), tax or other. Its label and amount, the boat it's for, the add-on, and KOS's cost and vendor (for add-ons). | Columns in `booking_pricing`, plus add-ons as JSON on the booking |
| **trip cost** (`booking_expense_line`, slimmed down) | KOS's other costs for a trip: fuel, dockage, extra crew, other | Same table, but today it also holds owner pay and the captain's cost |
| **event** (merged) | The history of a trip or an inquiry: stage changes, edits, money actions, messages sent, contact logs, notes. Who, when, and what it was before and after. | Two tables: `booking_event` and `booking_status_history` |

**Trip** in more detail. Each trip holds:
- a reference number, like KOS-1042
- the customer who pays
- the stage
- how it was booked (Instant Book, a request, or staff) and its source, where the
  business came from (Luke's list: Direct, Referral, Broker, Website, Google, Phone,
  Instagram, Boatsetter, GetMyBoat, Bach, Other)
- the inquiry it came from
- who brought the deal (a broker, or KOS itself) and the staff member working it
- the region and currency
- the deposit % and the balance due date
- "pay later", and why
- the guest's notes, the occasion, and staff notes
- who confirmed it and when
- if it was cancelled or lost: when, by whom, and why

### Money

| Record | What it holds | Today |
|---|---|---|
| **payment** (kept, reshaped) | One real payment for a trip: the amount and currency, the method (card, bank debit, Zelle, cash, check, wire or a marketplace), the status, the Stripe ids and Stripe's fee, who recorded it and a reference (for manual payments), and when it was received | Points at a booking, so one guest payment for a multi-boat trip is split into one row per boat. Refunds are rows here too. `payment_type` and `payable_type` are leftovers. |
| **refund** (new) | Which payment, the amount, the reason, who decided, the Stripe refund id, the status, and when | REFUND rows in `payment` |
| **dispute** (new) | A chargeback: which payment, the amount, the status (open, won, lost), and the deadline | A CHARGEBACK payment status |
| **owner payout** (`owner_payout`, kept) | Every payment to an owner, for one boat on one trip: the amount, the method (direct deposit, Zelle, or paid outside the app), the status (held, pending, paid, failed, reversed), the Stripe ids, a reference, and when | The same ledger, keyed by booking. Trips before 2026-10-16 have no rows, which is why the code needed a cutoff date. |
| **commission** (new, built later) | What a broker earns on a trip: the broker, what for (brought or worked the deal), the % and the amount, the status (owed, paid, cancelled), and how and when it was paid | Built and removed in early October. Only the old spreadsheet columns in `booking_ops` remain. |
| **stripe event** (kept) | Each Stripe webhook event, so it's handled once | Same |

### Settings and the rest

| Record | What it holds | Today |
|---|---|---|
| **settings** (`app_setting`, grows) | The policy numbers: the service fee (3.99%), deposit %, balance due days, quote hold hours and reminder days. Luke can change them without new code, and each trip keeps the numbers it was priced with. | Only the service fee and the mailing address |

These stay as they are: the sign-in tables, boat makes and models, blog posts, marketing
campaigns and rate limits. `review` stays for real reviews, and the fake "4.9 (183)"
badge goes.

## Worked out in one place

| Figure | How it's worked out |
|---|---|
| Trip total | The sum of its price lines |
| Paid | Payments received, minus refunds, minus lost disputes |
| Balance and due date | Total minus paid. The due date comes from the trip's schedule. |
| Payment status | Unpaid, deposit paid, paid in full, partly refunded or refunded, from what's paid compared with the deposit and the total |
| Owner owed | Each trip boat's owner pay, minus what's been paid to that owner for it |
| KOS revenue | Total, minus tax, owner pay, captain cost, add-on costs and trip costs |
| What KOS keeps | KOS revenue, minus broker commissions |
| Booked (in reports) | Trips that are Reserved, Confirmed or Completed |

Keeping one copy of each fact stops figures drifting apart. Today's copies, such as
`booking_ops.paid_cents` and `sent_to_owner_cents`, are the kind that can drift.

Each is worked out by one rule in the code (`shared/money`), and nowhere else.
`trip_figures` is a kept copy of each trip's results, so reports can add trips up: the
app works a trip's row out again after every change to its money, and on the live site
a daily check compares every row with a fresh working-out. Nothing that takes or sends
money reads the copy; it reads the payments themselves.

Prices are copied onto a trip when it's priced: its lines and its owner pay. So a later
change to a boat's rates or to the settings never changes a trip that's already priced.
Staff edits change the trip itself, and they're logged.

## What the database guards
These can't be left to the app, because two things can happen at the same moment:
- No two busy times on a boat overlap, so KOS can never double-book itself. Imported
  bookings from other platforms are checked by the app instead, because KOS can't stop
  those from happening.
- Each Stripe payment, refund and transfer has exactly one row, and each webhook event is
  handled once.
- Amounts are whole cents and can't be negative (discount and refund-credit lines are
  the exceptions).
- There's one customer per email address.

Payments, refunds and payouts are never edited once they've succeeded. A correction is a
new row, so the history always adds up.

## What goes away
- `booking_group`: a multi-boat trip is one trip.
- `booking_ops`: its cached totals (`paid_cents`, `client_paid`, `sent_to_owner_cents`),
  the GMV override, and the old agent and commission columns (any real history in them
  moves into commissions first).
- `booking_pricing`: replaced by price lines.
- The INQUIRY and PROPOSED booking statuses, and the public proposal link. The guest's
  trip page replaces the link.
- The card-fee waiver and the per-payment fee rules.
- `payment_type` and `payable_type` on payments.
- The OWNER_PAYOUT and CAPTAIN expense categories.
- `PAYOUTS_TRACKED_FROM`, and migration 0081's write to `sent_to_owner_cents` (both in
  this week's parked changes).
- The boat's "security deposit" field, and flags like `is_multi_day`, `needs_captain` and
  `requested_duration_days`.
- Money stored as dollars with decimals.

## Moving today's data (a preview)
Every booking on prod is a past, paid trip, so the move is mostly history. The gap
analysis will have the detail.
- **Customers:** one per email, from the bookings, the accounts and the marketing list.
  Marketplace relay addresses are kept out of the matching, so unrelated guests don't
  merge.
- **Inquiries:** bookings still in INQUIRY become inquiries, except boat-page requests (a
  boat and a time), which become Requested trips. A priced booking that started as an
  inquiry also gets a Converted inquiry, rebuilt from its booking type.
- **Stages:** past trips become Completed. A future BOOKED trip becomes Reserved, because
  today's "confirmed" only means the guest was emailed. A CANCELLED booking becomes
  Cancelled if money was paid, and Lost if not.
- **Trips:** a booking group becomes one trip, and a booking with no group becomes a trip
  of its own. Each booking becomes one trip boat.
- **Price lines:** from `booking_pricing` and the add-ons JSON.
- **Rates:** dollars become cents. Many KOS-managed boats' rates have no owner net, so
  staff fill one in first. For past trips, owner pay comes from their owner lines.
- **Owner pay and captain cost:** from the OWNER_PAYOUT and CAPTAIN expense lines.
- **Payments:** rows that are pieces of one Stripe payment join back into one payment on
  the trip. REFUND rows move to refunds.
- **Owner payouts:** they move from the booking to the trip boat. Each past trip with no
  payout row gets one "paid outside the app" row, so nothing old shows as owed.
- **Owners:** boats under KOS's record that really belong to someone else move to their
  real owner. This needs a list from Luke.
- **Busy times:** from `boat_blocking` and every booked trip. Imported events stay where
  they are. First, check that no future trips already overlap once turnaround is counted.
- **Commissions:** the old spreadsheet agent and commission columns move into commission
  records, if they hold real history.

## Choices for Aidan (not Luke)
1. **One customer record, with the marketing list folded in** (recommended), or keep
   `marketing_contact` separate and link it to the customer.
2. **A short trip number** (KOS-1042) that staff and guests can say on the phone
   (recommended).
3. **Policy numbers as settings** (recommended), so changing the deposit % doesn't need
   a code change.
4. **Pay brokers the same way as owners** when commissions are built: one payout ledger
   for both (recommended).
