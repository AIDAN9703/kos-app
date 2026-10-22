# KOS Yachts: architecture plan

_Status: **ON HOLD** (2026-10-21). The business model comes first: see
`docs/BUSINESS-MODEL.md`. This draft organizes today's data model; once the business
rules (`docs/BUSINESS-RULES.md`) and the new data model (`docs/DATA-MODEL.md`) are
signed off, it gets rewritten for them. The business policies (P1–P11) below moved to
`docs/BUSINESS-MODEL.md`._

---

## Why this exists

The app works, but the same business event (a payment landing, a trip being
cancelled, a boat being swapped) is handled in more than one place, and the copies
drift apart. Most of the bugs found in October came from that. Fixes then landed
wherever the bug was, which is why recent changes felt patched on instead of
designed. This plan says where each kind of code lives, so every change has one
obvious home.

**What doesn't change:**
- The stack: Next.js on Vercel, Neon Postgres, Drizzle, Better Auth, Stripe, Resend
  and Twilio.
- The data-layer door: pages, actions and routes go through a `*.data.ts` file, which
  checks who's asking.
- The double-booking guard in the database.
- Stripe Checkout for guests, and Stripe Connect for owners.

This is a reorganization in place, not a rebuild.

---

## The rules (short version)

1. **Every business event has exactly one function**, used by everyone who can cause it
   (an admin, the guest, Stripe, the daily job).
2. **That function owns one database transaction.** Its writes land together or not at
   all. Calls to Stripe and emails happen outside the transaction, never inside it.
3. **Money math lives in one module** (`features/bookings/lib/`). No other file adds up
   totals, balances, fees or owner shares.
4. **Every fact has one source of truth.** A stored copy (a cache) may exist for speed,
   but only the code that owns the fact writes it.
5. **History is fixed with data, not code.** A one-time correction is a migration that
   writes honest records. Business code never carries special dates or special cases
   for the past.
6. **Business policies are written down here** before they're coded, and the code
   follows the written policy.
7. **One concern per commit**, small enough to review and undo on its own.

---

## 1. Where code lives

| Layer | Where | Does | Never does |
|---|---|---|---|
| Doors | `app/`: pages, `"use server"` actions, API routes (webhook, cron) | Read the request, call one data function, refresh the page, turn errors into responses | Business rules, database access |
| Data files | `features/<area>/<area>.data.ts` | Check who's asking (`assertCan`, Stripe's signature, `CRON_SECRET`, a proposal token), validate input, call **one** use case (writes) or query (reads) | Multi-step writes, money math |
| **Use cases** (new home) | `features/<area>/use-cases/<event>.ts` | One business event: open the transaction, call queries, apply rules, then call Stripe and send emails once the transaction has committed | Checking permissions (already done), building UI shapes |
| Queries | `features/<area>/*.service.ts` | Read and write that area's tables; take part in the caller's transaction | Decisions that span areas, Stripe, email |
| Rules (pure) | `features/<area>/lib/` | Money math, status rules, charge plans: plain functions, no database, no I/O | Anything with side effects |
| Integrations | `shared/lib/services/` | Stripe, Resend and Twilio clients and email templates | Business decisions |

**Who calls whom.** Doors → data files → use cases → queries and rules. Use cases also
call integrations. Reads skip the use-case layer (data file → query). Simple CRUD with
no business event (blog posts, add-on catalog, boat photos) stays data file → query.

**What this replaces.** Today multi-step writes are split between data files
(`recordManualPayment`, `createDeal`, `markDealBooked`, `shiftCharterPartyWindows`) and
services (`bookingStatusService.cancel`, `stripe-settlement.service`). In this plan
they all become use cases. `booking.service.ts` (1,800 lines) splits into per-concern
query files as its events move out.

**The events** (each gets one use case):

| Area | Event | Triggered by | Today's code |
|---|---|---|---|
| Bookings | Create a proposal | Admin | `deal.data.createDeal` + `booking.service.createBookings` |
| | Change the price | Admin | `deal-money.data.updateDealPricing` |
| | Change the boat or dates | Admin | `booking.service.applyBoatIdChange`, `shiftCharterPartyWindows` |
| | Book | A payment landing, or an admin | `bookingStatusService.markBooked`, `confirmPaidBooking`, `markDealBooked` |
| | Confirm | Admin | `deal.data.confirmDeal` |
| | Cancel | Admin, or a full refund | `bookingStatusService.cancel` + extras in data files and settlement |
| | Complete | Admin (later automatic; see **D7**) | `bookingStatusService.complete` |
| Guest money | Card payment landed | Stripe webhook, success page | `fulfillCheckoutSession` (already one function) |
| | Off-card payment recorded | Admin | `deal-money.data.recordManualPayment` |
| | Refund synced | Stripe | `syncRefunds` |
| | Dispute opened or closed | Stripe | `handleDispute` |
| Owner money | Owner's share moves at payment | Card payment landed | `splitGuestPayments` |
| | Daily payout run | Cron | `runDailyPayouts` |
| | Zelle payout recorded | Admin | `recordZellePayout` |
| | Boats move to another owner | Admin | `moveBoats` + reclaim |

---

## 2. Transactions

- **Only a use case opens a transaction**, and one event is one transaction. Data files
  and queries never open their own.
- **Lock what you're changing.** A money event starts by locking the booking's row
  (`SELECT … FOR UPDATE`), so two events on the same booking happen one after the
  other. That replaces the special tricks added for concurrency: the "only insert if
  still uncovered" SQL in owner payouts, and the conditional status updates.
- **Outside calls after the commit.** The pattern for Stripe:
  1. Write our record as PENDING.
  2. Commit.
  3. Call Stripe with an idempotency key made from our record's id.
  4. Record the result.

  A reconciler settles anything left PENDING. That reconciler already exists for owner
  transfers.
- **Style** (how the transaction reaches the queries): see **D2**.

---

## 3. One source of truth per fact

| Fact | Source of truth | Copies allowed | Today's problem |
|---|---|---|---|
| What the guest owes | `booking_pricing` (price, fee snapshot) | — | The card fee is one number per booking, but it's charged per payment (see **D4**) |
| What the guest paid | `payment` rows, net of refunds | — | `booking_ops.paid_cents` / `client_paid` is a second copy that only manual payments update (see **D5**) |
| What the owner is owed | OWNER_PAYOUT expense lines | `booking_ops.expense_cents` (cache, written only by the expense-lines code) | OK |
| What the owner was paid | `owner_payout` ledger | `booking_ops.sent_to_owner_cents` (cache, written only by the payout code) | Today's uncommitted migration writes this cache directly (see **D3**) |
| Booking status | `booking.booking_status` + its history | — | OK |
| Availability | The exclusion constraint | — | OK |
| Who gets paid for a trip | `booking.owner_account_id` (snapshot of the boat's owner) | — | OK since the swap fix |
| Party totals | One function in the money module | — | Computed in 3 places today (`getPartyMoney`, the trip page's `partyMoney`, checkout) |

---

## 4. Money module

`features/bookings/lib/booking-money.ts` and `charge-plan.ts` already call themselves
"ONE place for a booking's money math". The rule becomes literal:
- Booking totals, balances, deposits, fees, party totals, owner shares and refund
  splits are computed there, from data passed in. They're pure functions.
- Use cases and queries load the data and call these functions. Screens and emails
  show what these functions return; they never re-add numbers.
- Party totals today exist in three versions. Two of them came from this week's
  changes, and they already disagree on a cancelled boat that kept money. They
  collapse into one function.

---

## 5. Stripe and other outside services

- Only `checkout` (sessions), the card-payment use cases and the owner-payout use
  cases call Stripe.
- Every Stripe write has an idempotency key derived from our own record.
- A webhook verifies the signature, records the event once (`stripe_event`), and calls
  the **same use case** the success page or the admin uses. There are no separate
  webhook versions of business logic.
- Emails and team alerts are sent by the use case after commit, once per event.
- Outside production, mail goes only to test inboxes by default (see **D8**).

---

## 6. Data fixes

- A one-time correction is a migration that writes true records, with a short comment
  saying why.
- **Past trips (today's uncommitted 0081).**
  - Marking finished trips COMPLETED: keep. It's the data fix you asked for.
  - The payout part changes to **D3**: payout-history rows, not a date in code and not
    a direct write to the cache.
  - 0081 has only run on dev, so it can be rewritten before prod.

---

## 7. Open decisions: architecture

### D1. Where multi-step business events live
- **A. Recommended: a use-case layer** (`features/<area>/use-cases/`). One home per
  event, callable by admins, guests, Stripe and cron alike. Data files stay thin.
- **B. Data files are the use cases.** Fewer files, but Stripe and cron events then
  need their own copies (which is how today's drift happened).

### D2. How a transaction reaches the queries
- **A. Recommended: explicit.**
  - The use case runs `db.transaction(async (tx) => …)` and passes `tx` to each query
    (`paymentQueries.markPaid(tx, …)`).
  - Write queries **require** `tx`, so forgetting it is a compile error, not a silent bug.
  - It's obvious from the code what's inside a transaction, and it's Drizzle's
    standard style.
  - This is practical once use cases call queries directly. Today it would mean
    threading `tx` through services that call services.
- **B. Implicit (today's `withTransaction`).** `db` joins the open transaction
  automatically, the way Better Auth, Rails and Django work. You can't forget it, but
  it's invisible when reading a query.
- If **A**: `withTransaction`, `withSavepoint` and `database/transaction.ts` are
  removed as each event moves over. Better Auth keeps its own `transaction: true`
  either way.

### D3. Payout history before tracking started
- **A. Recommended: write it into the ledger.**
  - One `owner_payout` row per past charter (status PAID, a new method value "paid
    outside the app", dated, reference "before payout tracking").
  - The cache follows from the ledger as usual.
  - `PAYOUTS_TRACKED_FROM` and the payout-code date check are deleted.
- **B. Keep the date cutoff in code** (today's uncommitted change).
- Related: `owner_account.direct_deposit_since` ("automatic payouts start when the
  owner turns on direct deposit") is a rule about the owner, stored on the owner, not
  a history patch. Recommended: keep. It's listed in **P11** so Luke can confirm the
  rule.

### D4. Where the card fee is recorded
- **A. Recommended: on each payment.**
  - A `fee_cents` column on each card payment row. The booking's fee is the sum of
    fees charged.
  - Waiving the fee for an off-card remainder is then trivial and exact, and reports
    can show fees collected.
  - Existing rows can be backfilled from the charge plan.
- **B. Keep one fee per booking.** Today's off-card-after-deposit fix re-prices the
  booking's fee to match.

### D5. `booking_ops` copies
- **A. Recommended:**
  - Drop `paid_cents` and `client_paid`. "Paid" always comes from `payment` rows.
  - Keep `expense_cents` and `sent_to_owner_cents` as caches, each written only by
    its owner.
  - Keep `gmv_cents` as the manual override it is.
- **B. Keep the copies** and update them from every payment path.

### D6. Multi-boat trips (charter parties)
- **A. Recommended now:**
  - Keep the model, with all party logic in one module: load the party's active boats,
    party money, booking every boat.
  - Every surface uses it, and the scattered party fixes collapse into it.
- **B. Redesign:** the trip (order) owns the payments, and boats are line items. This
  is cleanest, but it's a big change. Only worth it if parties are common.
- **C. Turn off multi-boat proposals** until they're needed. Existing ones keep
  working.
- Needs from you: how often do multi-boat trips actually happen?

### D7. Finishing trips
- **A. Recommended:** the daily job marks a BOOKED trip COMPLETED the day after it ends
  (the same timing as owner payouts). Otherwise "past but still BOOKED" comes back
  after every trip.
- **B. Manual only** (today).

### D8. Email from dev and preview
- **A. Recommended:** outside production, team alerts and guest emails go only to
  `@resend.dev` test inboxes unless a setting says otherwise. Owner emails already
  work this way. Today, dev team alerts go to contact@kosyachts.com.
- **B. Leave it to the `ADMIN_ALERT_EMAIL` setting.**

---

## 8. Open decisions: business policies (Aidan and Luke)

Each says what the code does today. "Uncommitted" means this week's changes, which
aren't live.

| # | Question | Today | Options |
|---|---|---|---|
| P1 | A guest cancels before the trip: what does the owner get? | Their whole share is pulled back | Nothing / a share of any forfeited deposit / per a written cancellation policy |
| P2 | A refund after the trip (goodwill): does it cancel the trip? | Uncommitted: no. The trip and the owner's pay stand | Confirm / cancel and claw back |
| P3 | Swapping boats after the guest paid | Uncommitted: the agreed price and deposit stay; the team re-prices on purpose | Confirm / re-price automatically (refused if below what's paid) |
| P4 | Paying the rest by Zelle after a card deposit | Uncommitted: the card fee already charged stays; no fee on the Zelle part | Confirm / refund the card fee / charge fee on everything |
| P5 | What "Booked" counts on the dashboard | Uncommitted: booked and sailed trips only | Confirm / include sent proposals as a separate "pipeline" figure |
| P6 | The 3.99% + $0.99 card fee | Charged on every card payment | Stripe allows at most 3%, on credit cards only: lawyer, or build it into prices |
| P7 | Booking deposit vs damage deposit | The boat's "security deposit" becomes the booking's deposit by default | Keep / separate the two concepts |
| P8 | A damage hold on the guest's card | None | Add one (a hold placed before the trip and released after, as Boatsetter does) / no |
| P9 | A chargeback after the owner was paid | The team is alerted; nothing automatic | Take it from the owner's next payouts (put this in the owner agreement) / KOS absorbs it |
| P10 | Affirm and Klarna at checkout | On in Stripe; cost about 6%, more than the fee KOS charges | Keep / turn off / price for it |
| P11 | Automatic payouts start when the owner turns on direct deposit | Built (0080) | Confirm / pay everything owed regardless |

---

## 9. This week's uncommitted changes, against this plan

| Change | Verdict |
|---|---|
| One function records a card payment (`fulfillCheckoutSession`), and only waiting payments become paid | **Keep.** Moves into a payments use case (D1) |
| Database connection is a pooled `pg` connection (Neon/Vercel's recommendation) | **Keep** |
| Better Auth `transaction: true` | **Keep** |
| `withTransaction` / `withSavepoint` / `database/transaction.ts` | **Depends on D2.** Replaced by explicit `tx` if A |
| Transactions opened in data files | **Rework:** these move into use cases (D1) |
| Status changes lock the booking; cancelling twice is harmless | **Keep** |
| Open checkouts closed after price changes, Zelle payments, cancellations and swaps; a paid checkout is never reopened | **Keep** |
| A held instant booking stays held | **Keep** |
| `PAYOUTS_TRACKED_FROM` and 0081's direct cache write | **Replace** with D3 |
| Party totals in `getPartyMoney` and the trip page's `partyMoney` | **Rework** into one money-module function (rule 3, D6) |
| Owner-payout "only insert if uncovered" SQL | **Replace** with a row lock in the use case (section 2) |
| Fee kept on Zelle after a card deposit (re-prices the fee) | **Depends on D4 and P4** |
| Cancelled boats dropped from a party; refunds hit them first | **Keep** for now; folds into D6 |
| Refund after the trip doesn't cancel; swap keeps a paid price; dashboard "Booked" | **Pending P2, P3, P5** |
| A Zelle payment books the whole party; marking a party booked is all-or-nothing | **Keep** |
| Success page add-ons line and bank-payment message; cancelled trip hides its balance; admin uses the real fee | **Keep** |

Also local and unpushed: the four commits `548fbdf…4fc816b` (owner payouts and the
confirm flow). The owner-payout commit's concurrency SQL gets the row-lock treatment
above.

---

## 10. Order of work

Each step is its own small commit or series, checked on dev before the next one.

1. **Decide.** Settle D1–D8 and as many of P1–P11 as possible. Update this file.
2. **Foundation, no behavior change:**
   - Create the `use-cases/` homes.
   - Set up the transaction style (D2).
   - Gather party money and every other total into the money module.
3. **Move events one at a time**, in this order:
   1. Card payment
   2. Off-card payment
   3. Cancel
   4. Refunds and disputes
   5. Change price
   6. Change boat or dates
   7. Create proposal
   8. Book, confirm, complete
   9. The owner-payout events

   Each move deletes the old copies.
4. **Data fixes as migrations:** rewrite 0081 (past trips complete plus payout history,
   D3).
5. **Lifecycle:** trips complete themselves (D7). Dev email safety (D8).
6. **Multi-boat** per D6.
7. **Then**, as agreed: automated tests for the money module and use cases, CI on every
   push, and error monitoring.
8. **Live Stripe Connect checklist** (platform profile, Express payout settings off,
   1099s) before the first owner goes on direct deposit.
