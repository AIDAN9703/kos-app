# KOS Yachts gap analysis

> **Status note (2026-10-23): the gaps are closed on branch `dev`.**
> - **How it was done.** Not in steps, as section 1 planned. On 2026-10-22 the whole core
>   was rebuilt at once on the `dev` branch, to `docs/ARCHITECTURE.md` and
>   `docs/SCHEMA.md`. Prod moves over in one cutover (APP-STATE section 16). So there is
>   a switch-over night after all, rehearsed first on a copy of prod.
> - **What's built.** Every row in sections 2 to 5, except CI and error monitoring
>   (section 5), which are still in the backlog. Everything in section 11 is deleted:
>   the code by wave 4, the old tables by migration 0088 (the same night as the cutover:
>   one release, through 0107). Phase 0's fixes (sections 6 and 7) are on `dev` too, and ship
>   with the merge.
> - **Data still to come:** moving each boat to its real owner (Luke's list), regions
>   for the boats that have none, and owner nets on the rates.
> - **The two section 6 items left open then are done:** the "Card processing fee"
>   wording is now "Service fee" everywhere, and calendar feed links can be revoked.
> - **Section 10's "still wrong" list:** APP-STATE was rewritten, and "from" prices now
>   include cleaning and the fee. The FAQ's "all in" and "plus gratuity" packages are
>   still not recorded on any boat.
> - **Not built:** the "Later" row of section 8 (APP-STATE section 14).
> - **Still open:** `docs/BACKLOG.md`.
>
> The rest of this file is kept as written on 2026-10-21, for the record.

_Status: **DRAFT** (2026-10-21). It compares the app today with `docs/BUSINESS-RULES.md`
and `docs/DATA-MODEL.md`. "Today" means the code in the working tree, including this
week's parked changes. It's based on reading the code only. Nothing was run against
prod, so anything marked "unknown" needs the prod check (section 9)._

## What a gap analysis is
For each part of the app, it answers four questions:
1. What does it do today?
2. What do the new rules need?
3. So what happens to it? One of:
   - **keep**
   - **reshape** (same idea, changed)
   - **rebuild**
   - **new**
   - **delete**
4. How big is that, and what has to come first?

Sizes are for one developer working by hand:
- **S:** under a day
- **M:** 2–4 days
- **L:** 1–2 weeks
- **XL:** more than that

With Claude writing most of the code it goes faster. Your reviews, testing and the prod
migrations set the pace.

## 1. The short answer
- **About half the app carries over.** That includes:
  - sign-in
  - the boat pages, search and the map
  - the blog and marketing email
  - owner accounts and Stripe Connect
  - the Stripe webhook log, and the single payment path from this week
  - the admin shell
- **The core gets rebuilt: how a sale is recorded.** Today one `booking` row does five
  jobs: lead, quote, trip, payment and operations. A multi-boat trip is several bookings
  glued together. Most of the special cases and bugs come from that.
- **It changes in place, in steps.** Each step does four things in order:
  1. adds the new tables
  2. moves the data
  3. switches the code over
  4. removes the old parts

  The app keeps working after every step. There's no second app and no big switch-over
  night. The `booking` table itself becomes the "trip boat" table, so its ids and history
  stay put.
- **Size:** about 20–25 developer-weeks by hand. With Claude doing most of the coding,
  plan on roughly 3 months, phase by phase (section 8).
  - That's longer than my earlier 4–8 week guess. The mapping found much more of the app
    leaning on the booking record than I'd assumed.
  - For example, 44 files touch boat rates, the Zelle fee waiver is in 22 files, and
    "card fee" wording is in 33.
- **A few live problems should be fixed first** (section 6). They're small, and some are
  legal or privacy risks today.

## 2. Sales

| Part | Today | Verdict | Size |
|---|---|---|---|
| Customers | Name, email and phone are copied onto every booking. Accounts and the marketing list are separate. A guest's account is linked to their bookings only at sign-up or verification, and pricing an inquiry drops the link (a bug). There's no way to sign in by email without a password. | **New** customer record. Accounts link by verified email. Add sign-in with an emailed code. | L |
| Inquiries | Booking rows in the INQUIRY status, created in 4 places: the home form, term charters, the boat page and marketplace emails. Phone and Instagram leads can't be logged. "Lost" is stored as cancelled plus archived. | **New** inquiry record and inbox. Boat-page requests become Requested trips. Add a "log an inquiry" form, claiming, and the 24-hour alert. | L |
| Trips and stages | INQUIRY → PROPOSED → BOOKED → COMPLETED or CANCELLED. Any payment, or a $0 "Mark as booked", makes a trip BOOKED. "Confirmed" only means the guest was emailed. Completing is manual, one boat at a time. | **Rebuild** around the trip and its stages | XL |
| Multi-boat trips | A `booking_group` of separate bookings, with party-only code in more than 15 places: checkout, settlement, refunds, emails, the profile and the board. Prod had 0 groups in August. | **Rebuild** as trip boats, inside the trip rebuild | (in XL) |
| Quote links | Public `/bookings/proposal/[token]` pages that never expire. Anyone with the link can pay without signing in. | **Delete.** The trip page in the guest's account replaces them, and old links redirect to sign-in, then the trip. | M |
| Admin deal page | One page for both inquiries and trips. Confirm, cancel and price work per booking. | **Rebuild:** confirm each boat, captain and owner pay on each boat, Lost kept separate from Cancelled | L |
| Board | Inquiries and trips mixed. Brokers see only their own deals and can't claim any. | **Reshape:** stages, claiming, inquiries moved out | M |
| Guest profile | Trips are found by account. A multi-boat trip shows as separate trips. | **Reshape:** trips found by customer, and a Quoted trip paid here | M |

## 3. Money

| Part | Today | Verdict | Size |
|---|---|---|---|
| Boat rates | The guest price is in dollars. The owner rate is in cents and often missing on KOS-managed boats. Only owner-listed boats have a margin. A "security deposit" field is really the first payment. | **Reshape:** owner net and guest price in cents on every rate, by hours or days, and a margin on every boat. Drop the deposit field. | M |
| Price lines and the fee | One `booking_pricing` row per boat, with add-ons as JSON in dollars. The fee is 3.99% + $0.99, split across payments, plus a Zelle waiver. Once the fee is waived, the guest can't pay by card at all. | **Rebuild** as trip lines with one flat 3.99% service fee line. Delete the waiver and the $0.99. | L |
| Payment schedule | An optional fixed deposit, and the balance any time. No due dates or reminders. Instant Book takes 100%. | **New:** deposit %, due date, reminders, overdue alerts | M |
| Checkout and payments | One payment row per boat on a shared Stripe session. Instant Book has its own path. The webhook log and this week's single recording path are sound. Nothing makes a Stripe payment unique. | **Reshape:** one checkout and one payment per trip, Instant Book on the same path, "Service fee" wording, card and bank debit | XL |
| Refunds and disputes | Refunds are made only in Stripe's dashboard, then split across boats. A full refund cancels the trip automatically. A refund makes the guest look like they owe money again. Disputes flip payment rows back and forth. | **Rebuild:** a refund record (no automatic cancel; a negative line when it lowers the price) and a dispute record | L |
| Manual payments and receipts | No reference or received date. A Zelle deposit gets no receipt until the trip is paid in full. Receipts show no due date. | **Reshape** | M |
| Reports and caches | `booking_ops` keeps copies. `paid_cents` is written only by manual payments, and the owner-payout figure exists in two versions. Months are counted in UTC, and balances only look 60 days back. | **Delete** `booking_ops`. One trip-money module feeds the dashboard, board, boat pages and assistant. Record Stripe's fee on each payment. | M |
| Currency | Set per boat (USD, EUR or GBP), but payouts, manual payments and emails assume USD, and reports add currencies together | **Reshape:** USD only, with guards. Euros when Greece is real. | S |

## 4. Owners, crew and staff

| Part | Today | Verdict | Size |
|---|---|---|---|
| Owner records | Every staff-held boat sits under KOS's own record. The boat form can change a boat's owner without moving its trips or held money. | **Keep** the tables. Move each boat to its real owner (needs Luke's list); KOS's record keeps its 2 boats. | S code, M data |
| Owner pay | The sum of OWNER_PAYOUT expense lines. It's copied from the rate only when the guest pays, and only if the trip length matches a rate, so custom and broker-made trips have none. | **Rebuild:** an amount on each trip boat, set when the trip is priced | M (inside the trip rebuild) |
| Owner payouts | A solid engine: split at payment, held, released the day after the trip. It's keyed by booking, and this week's parked changes add a cutoff date for old trips. Cancelling claws back everything, and a Zelle payout can be hard-deleted. | **Reshape:** keyed by trip boat, past payouts written as "paid outside the app", the cancellation share (9.3), and corrections as new rows | L |
| Owner portal | Managers see guest prices and can edit net rates. An owner's edit changes the rate and the guest price at once, and tells no one. New listings go through a review queue. Owners can't block dates. "List your boat" offers "I captain it myself". | **Reshape** | M |
| Captains and crew | Captains can never be activated (a bug). No license, boat or overlap checks. Their cost is a manual expense line. | **Reshape.** The bug fix is S and can ship now. | M |
| Brokers and commissions | Brokers can book a trip with $0 paid and cancel paid trips, but can't record a Zelle payment. One "assigned" field, overwritten when a deal is reassigned. | **Reshape:** claiming, and one Assigned to on every trip: an admin, or the guest's own broker, since each guest is KOS's or one broker's client (2026-11-05). Commissions are **new**, and later. | S–M now, M later |
| Roles and permissions | Logins already hold a list of roles, and every check goes through one door (`assertCan`). "Record a payment" and "pay an owner" share one permission. | **Reshape** to the permission table in rule 13, with those two permissions split | M |
| Money log | `booking_event` misses manual payments, owner-pay edits, payouts and role changes | **Reshape** into one event history | M |
| Two-factor sign-in | None. | **Dropped** (2026-11-02, Luke: not required for anyone) | — |

## 5. Calendar, messages and platform

| Part | Today | Verdict | Size |
|---|---|---|---|
| What blocks a date | The database guards only BOOKED bookings, without turnaround. Blocks have no screen, so nothing writes them. Nothing holds a date while a guest pays. When a payment lands, it isn't re-checked against blocks or imported bookings. | **Rebuild:** one busy-time table under one database rule, holds that expire, and a sweeper job | L |
| Imported calendars | An hourly import that's safe to repeat. Imports are never checked against KOS trips. | **Reshape:** checked when a trip is booked, and clashes flagged | S |
| Export feed | Booked trips with the guest's name, email, phone and pickup point. The links never expire. | **Rebuild:** busy times only | S |
| Hours, minimum hours, notice | Checked in the browser only, or just shown | **New** server checks | S |
| Regions | No region concept, just a time zone per boat (16 options). Some boats are outside the four regions. | **New** region on each boat. Times and reports per region. | M |
| Guest emails | 4 of the 8 messages in rule 14 exist. The confirmation promises arrival details that nothing sends. Dev and preview email real guests. | **Reshape:** 5 new templates, a message log, test inboxes outside production | M |
| Team alerts | All go to one inbox. No alerts for the 24-hour reply, "not confirmed", overdue balances or calendar clashes. | **Reshape:** add those, routed to the trip's staff owner | S |
| Texts | Only quote links are texted. Consent is never checked, and there's no STOP or HELP handling. | **Rebuild:** consent on the customer, a check before sending, STOP and HELP | M |
| Marketing consent | On by default, and every booked guest is added automatically. Nothing records when or how anyone agreed. | **Reshape:** consent records, nothing added automatically (built so, then changed on 2026-12-23: marketing email is on for everyone who gives their email, and says so; BUSINESS-RULES 14.2) | M |
| Cookies | The banner only closes. Google Tag Manager and Analytics load everywhere, admin pages included. | **Rebuild** | S |
| Scheduled jobs | 3 jobs, each safe to repeat | **New:** one scheduler that completes trips, expires holds, and sends reminders and alerts | M |
| Tests, CI, error monitoring | None | **New:** money-rule tests first, then CI (lint, typecheck, tests on every push) and Sentry | M |
| Migration runner | Still on the old database driver, so a migration can half-apply | **Reshape** before the calendar migration | S |
| Database connection | A pooled `pg` connection with transactions (parked this week) | **Keep.** New code passes transactions explicitly (ARCHITECTURE D2). | — |

## 6. Fix now
These problems are live today and small, and they don't need to wait for the redesign.

_Progress (2026-10-21):_ coded on the `dev` branch, one commit per fix, with
section 7's two reworks done. They pass typecheck and lint. They were tested on the
Neon `dev` branch, each fix area on its own throwaway copy: the original suites
(63 checks), a test-card payment in the browser, and new tests for every fix. The bugs
those tests found are fixed in follow-up commits. Moved to phase 3: the "Card processing fee" wording, which only holds up
once the Zelle waiver goes too (33 files). Still open: calendar feed links never
expire, which needs a new token scheme.

| Problem | Why it matters | Size |
|---|---|---|
| The calendar feed shares guests' names, emails and phone numbers | Privacy: anyone with a link sees them, and the links never expire | S |
| Texts ignore consent, and there's no STOP | Texting rules (TCPA) | S to stop texting without consent; M for STOP handling |
| Analytics load before cookie consent, admin included | Privacy rules, and GDPR once Greece is live | S |
| The map shows a made-up "4.9 (183)" rating (`MapMarker.tsx:138`) | Fake reviews are a consumer-protection risk | S |
| Captains can't be activated | No captain made in the app can be assigned | S |
| "Mark completed" works on future trips | Completing a future trip frees its date for someone else | S |
| Pricing an inquiry drops the guest's account | The trip disappears from the guest's profile | S |
| A full Stripe refund cancels a future trip by itself | Staff lose control of the trip (rule 9.2) | S |
| A payment that lands isn't re-checked against blocks or imported bookings | A trip can be booked on top of a booking from another platform | S |
| Dev and preview send email to real guests | A test can email a customer | S |
| Instant Book says "Self-Drive", and checkout says "Card processing fee" | Contradicts crewed-only (1.1) and the fee's name (4.2) | S |
| The fee's $0.99 | You asked for a flat 3.99%. It's one setting (`service_fee_fixed_cents` to 0). | S |

## 7. This week's parked changes
They fix real money bugs on the live app, and the new core builds on two of them: the
pooled connection and the single payment path.

| Change | Under the new model |
|---|---|
| Pooled database connection; Better Auth transactions | Keep |
| One function records a card payment, so reloading the success page can't undo a dispute | Keep. It becomes the trip's payment path. |
| Open checkouts are closed after a change or a cancellation | Keep |
| Status changes lock the row, and cancelling twice is harmless | Keep, moved to the new stages |
| A refund after the trip doesn't cancel it; "Booked" counts booked and sailed trips | Keep. They match rules 9.7 and 6.8. |
| Migration 0081 marks past trips complete | Keep, but first make the admin calendar show completed trips. Today it shows BOOKED only, so past trips would vanish from it. |
| `PAYOUTS_TRACKED_FROM`, and 0081's write to the payout copy | **Replace** with "paid outside the app" payout rows |
| Party money, and cancelled boats in a party | Replaced by the trip rebuild. Harmless until then. |
| Keeping the card fee after a Zelle balance (`cardFeePaidCents`) | **Delete** once the fee is a flat 3.99% |
| `withTransaction`, the implicit transactions you found confusing | Keep for today's code only. New code passes transactions explicitly, and `withTransaction` goes away with the old code. |

**Recommendation:** ship them in phase 0, after two changes:
1. Write payout history as "paid outside the app" rows, instead of the cutoff date.
2. Make the admin calendar show completed trips.

Leaving the bugs live for three months is the bigger risk. The 4 local commits (owner
payouts, the confirm flow, the brand) ship with them, once their migrations (0077–0080)
are confirmed on prod.

## 8. The order of work

| Phase | What's in it | Rough time |
|---|---|---|
| **0. Fix now** | Section 6, and landing this week's changes (section 7) | 1 week |
| **1. Safety nets** | Tests for the money rules, CI, error monitoring, the migration runner, test inboxes outside production | 1 week |
| **2. People** | Customer records and account linking, sign-in by emailed code, inquiries and their inbox, every boat's real owner, the permission table and the money log | 2 weeks |
| **3. The trip** | See the list below | 4 weeks |
| **4. Calendar and regions** | Busy times under one database rule, holds, blocking dates for staff and owners, flagging clashes with imported calendars, server checks, regions | 1.5 weeks |
| **5. Paying on schedule, and messages** | Deposit % and due dates, reminders and overdue alerts, trips that complete themselves, the new emails, texting consent, marketing consent | 2 weeks |
| **6. Owners and crew** | Owner portal changes, the owner's share on cancellations, captain checks | 1.5 weeks |
| **Later** | Broker commissions, refunds issued from the app, charging a saved card, trip credits, euros for Greece, the QuickBooks export, a captain view | — |

Phase 3 covers:
- trips and trip boats, and their stages
- price lines and the flat fee
- rates in cents, and owner pay on each boat
- one payment per trip, plus refunds and disputes
- payouts keyed by trip boat
- the trip page in place of quote links, and the deal page and board
- deleting the old tables and the party code

"Rough time" is calendar time: Claude writes the code, and you review, test and run the
prod migrations. Each phase ships on its own, so you can pause after any of them.
Phases 0–3 are the shortest path to a clean core, about 8 weeks.

## 9. What each phase needs first

| Phase | Needs |
|---|---|
| 0 | Your go-ahead on landing this week's changes (section 7), and whether the flat 3.99% goes live now |
| 1 | Nothing |
| 2 | The prod check (below). Luke's list of which boats belong to whom. What to do with boats outside the four regions (Luke #18). The lawyer on marketing consent for existing contacts. |
| 3 | Owner nets for every KOS-managed boat's rates (staff fill them in). Luke #4–8 and #19: fee base, fuel, a captain line, the cancellation share, discounts, rounding. |
| 4 | Luke #3 (how long a quote holds the date) |
| 5 | Luke #1, #2 and #15 (deposit, due date, reminder timing). The lawyer on texting and marketing consent. |
| 6 | Luke #12 (what owners see) |
| Later | Luke #9 (Greece), and #16–17 (commissions) |

**The prod check.** I can't read prod, so I'll write a set of read-only queries for you
to run. They answer what the code can't:
- which boats sit under KOS's record, and which of them belong to someone else
- boats per time zone and per currency
- inquiries by type; booked trips with nothing paid; booking groups
- payments split across boats; open Payment Links; refunds and disputes
- GMV overrides, and any data in the old commission columns
- rows in `boat_blocking`, owner payout rows, and which migrations have run
- marketing contacts and where they came from

## 10. Found along the way
**Corrected in the business docs:**
- Logins can already hold several roles (the docs said one).
- Refunds never cancel a trip on their own (9.2). Today a full Stripe refund does.
- The database can't guard against bookings imported from other platforms, because KOS
  can't stop those from happening. They're checked and flagged instead (10.2).
- A bank payment that's still clearing now holds the date (10.1).
- An Instant Book checkout that isn't finished leaves nothing behind.
- Owner pay on a cancelled trip waits for the refund decision (9.3).
- A dispute keeps any held owner pay held (9.8).
- Inquiries get the same history as trips, and every guest records whose client they are.
- A refund that lowers the price goes on the trip as a negative line, so the guest
  doesn't show as owing it (9.1).
- A boat changing owners keeps its past trips with the old owner (11.8).
- New owner listings stay off the site until staff turn them on.
- An owner's rate change never overwrites a price staff set by hand (3.4).

**Still wrong somewhere else:**
- `docs/APP-STATE.md` says fuel and crew costs don't reduce revenue. The code subtracts
  them.
- The FAQ describes "all in" and "plus gratuity" packages, but no boat records which it
  is.
- "From $X/hour" prices leave out cleaning and the fee (rule 4.1).

## 11. What gets deleted, in the end
**Tables and columns:**
- `booking_group`, `booking_ops`, `booking_pricing`, `boat_blocking` and
  `booking_status_history`
- `booking.public_token`, `published_at` and the lead columns
- the INQUIRY and PROPOSED statuses
- `payment.payable_type` and `payment_type`
- `boat.deposit_amount`
- the OWNER_PAYOUT and CAPTAIN expense categories
- the $0.99 setting
- the old commission columns, once their data has moved

**Code:**
- the party functions and the quote pages and actions
- the fee waiver, plus `charge-plan.ts`'s deposit and waiver logic and
  `refund-allocation.ts`
- the separate Instant Book path and the Payment Link branch
- `PAYOUTS_TRACKED_FROM` and the synthetic owner line
- the listing review queue
- the marketing auto-add and the unconditional analytics loader
- the old database driver
