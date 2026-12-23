# KOS Yachts: how the business works (questions to settle first)

_Status: **Background** (updated 2026-10-25), for Aidan and Luke. These are the
questions behind the business rules, with Aidan's answers from 2026-10-21. The answers
became `BUSINESS-RULES.md`, and the new app is built on them (being tested, not live
yet). Read `BUSINESS-RULES.md` first; this file explains the thinking behind it._

## Decisions so far (Aidan, 2026-10-21)

| # | Decision |
|---|---|
| F1 | **Concierge first, with a real owner portal.** Owners will be invited by email to sign up. They see their dashboard and analytics, edit their boats and their pricing (their net rate), and get paid through KOS's Stripe. KOS still manages bookings and boats whenever needed, so admin must be able to edit anything. |
| F2 | **Trip model.** A trip is what's sold, paid and cancelled; it has one or more boat legs. |
| F3 | **Inquiry → Proposal(s) → Trip** as separate, linked records. _Narrowed by answers 5 and 8 below: an inquiry is just a question, and there's no separate proposal (the trip at its Quoted stage is the quote)._ |
| F4 | **Requested → Quoted → Reserved → Confirmed → Completed.** "Confirmed" means the boat (with the owner) and the captain are reconfirmed. Payment is a separate track. |
| F5 | **One model: owner's net rate + KOS margin.** Whether KOS owns any boats outright is still open (Q1 below). |
| F6 | **Every payee explicit.** Captains are KOS employees paid through payroll outside the app, so the app tracks captain cost per trip (for margin) but doesn't pay captains. |
| F7 | **Payment schedule:** a deposit % at reservation, the balance due X days before, automatic reminders, optionally charging the saved card. The numbers are still to set. |
| F8 | **Refunds stay manual for now:** staff decide case by case. They're recorded properly, but there's no policy engine yet. Luke may add cancellation rules later. |
| F9 | **No damage hold for now**, but "booking deposit" and "damage hold" stay separate ideas, so a hold can be added later. |
| F10 | **Gratuity is optional and the app doesn't charge it** (corrected later on 2026-10-21): guests tip the crew directly, usually 10–20%, by Zelle or Venmo after the trip. The card fee goes the compliant way (Q6). Sales tax: ask the accountant. |
| F11 | **Crewed only.** Captains are KOS employees, licensed, and provided by KOS. |
| F12 | **Everything listed blocks a date:** booked trips, soft holds, owner use, maintenance, weather, other calendars, turnaround. |
| F13 | **A customer record for everyone, and an account is required to book.** No guest bookings (Luke's rule). Customers see their trips in their profile. |
| F14 | **One payer per trip.** Groups split the cost among themselves. |
| F15 | **Several regions:** Miami, Chicago, Connecticut and Greece (euros). Keep time zones. Currency is still open (Q2). |

**The 11 quick answers (Aidan, 2026-10-21):**
1. **KOS owns 2 boats.** No special complexity: they sit under KOS's own owner account, with no owner pay.
2. **Greece:** unknown. Ask Luke. The model supports a currency per region; build USD first. (Since 2026-11-04 it doesn't: 0094 dropped `trip.currency` and `region.currency`, and money is USD only.)
3. **Multi-day and week-long term charters happen** (the bigger boats).
4. **Keep Instant Book.** It's used, especially on boats with connected calendars.
5. **An inquiry is just someone asking** (the homepage form and the like). It's not a stage of a booking. No account is needed to ask; an account is needed to book.
6. **One fee on every booking, however they pay: a flat 3.99%**, with no $0.99 fixed part. Aidan would prefer the name "credit card processing fee" (see the naming note in BUSINESS-RULES.md).
7. **Gratuity: optional, and not charged by the app** (corrected): guests tip the crew directly, usually 10–20%.
8. **KOS staff confirm with the owner or company** and record it. **No separate "proposal" concept for now:** no options, no versions.
9. **Add-ons:** track what they cost KOS; vendors are paid outside the app.
10. **One person can hold several staff roles.** Admin and sales for now.
11. **Most owners won't use the portal.** KOS keeps managing their boats indefinitely. Every owner still gets a record; logging in is optional.

**Added later the same day:** KOS's revenue on a trip is split between what KOS keeps and
a **commission to the broker** who brought or worked the deal. KOS has many brokers. It
isn't a priority yet, but the model makes room for it (BUSINESS-RULES 2.6).

The rules built from these are in `docs/BUSINESS-RULES.md`, and the data model is in
`docs/DATA-MODEL.md`.

**The 11 quick questions as originally asked** (answered above):
1. Does KOS own any boats itself, or does every boat have an outside owner who gets paid?
2. Greece: are those trips sold and paid in euros? Are Greek owners paid in euros? Are they mostly week-long charters?
3. Do you sell multi-day or week-long charters anywhere today?
4. Instant Book: keep it, or every booking goes through a proposal for now?
5. Can someone send an inquiry without an account (the account is required only when they book)?
6. Card fee: which option? (A) a service fee on every booking however they pay, shown up front; (B) fold it into prices; (C) a true card surcharge (at most 3%, credit cards only).
7. Gratuity: what %, and is it charged on the boat price only, or on add-ons too?
8. Confirming with the owner: does the owner confirm in their portal, or does KOS staff confirm with them by phone or text and record it?
9. Proposal options (boat A or B in one proposal) and an e-signed charter agreement: want both?
10. Add-ons (catering, decorations): provided by KOS or by outside vendors? Should the app track what they cost KOS?
11. Who works at KOS: just sales and admins, or also operations and finance roles? Can one person hold several roles?

## How to read this

Each question says:
- **today**: what the app does now
- **suggested**: what most charter companies do, adapted to how KOS works

Mark each one ✅ (agree), ✏️ (change it to…), or ❓ (discuss).

- ★ **Foundation.** Changes the shape of the data: what a booking is, who gets paid.
  Settle these first.
- ◆ **Policy.** A rule or a number (deposit %, cancellation windows). Easy to change
  later, if the foundations support it.
- ○ **Later.** Real, but not needed for launch.
- ⚖️ **Needs a lawyer or accountant** before we decide.

There are about 110 questions. Only the 15 foundations need real discussion. Most of
the rest come with a suggested default you can just confirm.

---

## Part 1: The foundations

### ★ F1. What kind of business is KOS, now and in two years?
- **Today:** two models half-built side by side:
  - concierge: staff quote, guests pay KOS, KOS pays owners
  - marketplace: owners self-list with a markup, and guests Instant Book
- **Options:**
  - concierge only
  - concierge first, with owner tools for the boats KOS manages
  - a real two-sided marketplace like Boatsetter
- **Suggested:** concierge first. Keep the owner portal for owners KOS works with.
  Decide whether public self-listing and Instant Book are strategic or experiments.
- **Why it matters:** it decides who sets prices, who approves bookings, what owners
  can do, and how much of the app is needed at all.

### ★ F2. What does a customer actually buy?
- **Today:** every boat is a separate booking record. A multi-boat trip is a "group"
  of separate bookings, each with its own payment rows. Multi-day exists as a flag
  that nothing uses.
- **Suggested:** a **Trip** (reservation) is the thing that's sold, paid and
  cancelled. A trip has:
  - one or more **boat legs**: boat, time window, captain and crew, and that boat's
    owner pay
  - the guest, the proposal link, the payments, the policies and the add-ons
  - one day or several
- **Why it matters:** this is the core of the data model. Multi-boat and multi-day
  stop being special cases.

### ★ F3. Inquiry, proposal, trip: one record or three?
- **Today:** one record goes INQUIRY → PROPOSED → BOOKED. There's one proposal per
  inquiry, edits overwrite it, and the link never expires.
- **Suggested:** three linked records:
  - an **Inquiry** (someone asked)
  - one or more **Proposals** (a quote with options, versions and an expiry)
  - a **Trip**, created when the guest commits by paying the deposit or signing
- **Why it matters:** it changes the sales pipeline, reporting (conversion), and what
  the guest sees.

### ★ F4. When is a trip "booked", and when is it "confirmed"?
- **Today:** any payment makes it BOOKED and locks the calendar. Staff click
  "Confirm" later, which is allowed even at $0 paid. The terms say a booking is
  "confirmed only once full payment is received". Payment status and booking status
  are mixed together.
- **Suggested:** one written sequence:
  1. Requested
  2. Quoted
  3. Reserved (deposit paid; date held)
  4. Confirmed (boat and captain confirmed)
  5. Completed

  Payment is a separate track: unpaid → deposit paid → paid in full → refunded. A trip
  isn't Reserved without money, unless staff choose an explicit "pay later" option
  (for corporate clients, say).

### ★ F5. How does KOS make money on each kind of boat?
- **Today:** three different ways:
  - owner-listed boats: owner's rate × (1 + markup %), rounded up to $5
  - KOS-managed boats: the guest price and the owner's pay are typed separately
  - KOS-owned boats: no owner pay
  - Marketing copy also says "15–30% commission", which nothing stores.
- **Suggested:** one model for every boat KOS doesn't own: **owner's net rate + KOS
  margin**, with a per-trip override. KOS-owned boats have costs instead of owner pay.
  Admins see the margin on every trip.

### ★ F6. Who gets paid what from a trip, and when?
- **Today:**
  - The owner's pay is a cost line on the booking, paid the day after the trip (by
    direct deposit or Zelle).
  - Captain and crew pay are only cost lines, with no payouts.
  - Add-ons, cleaning and the captain fee all stay with KOS.
- **Suggested:** treat every payee explicitly: the owner, the captain, the crew, and
  vendors (catering, decorations). Each has an amount per trip, a payout method and a
  status. The owner's pay is a contract amount, not a "cost line".

### ★ F7. When does the guest pay?
- **Today:**
  - The deposit is an optional fixed amount (it defaults to the boat's "security
    deposit" field).
  - The balance can be paid any time, with no due date and no reminders.
  - Instant Book takes 100%.
  - The terms say a 50% deposit, with the balance due 24 hours before.
- **Suggested:** a payment schedule on every trip: a deposit % at reservation, the
  balance due X days before the trip, automatic reminders, and optionally charging
  the saved card. (See D1–D4 for the numbers.)

### ★ F8. Cancellations, weather and no-shows
- **Today:**
  - Each boat shows a cancellation sentence (24h, 5 days or 14 days) that nothing
    applies.
  - Staff cancel with a reason, and refunds are done by hand in Stripe.
  - The owner loses their whole share on any cancellation.
  - The terms say refunds are "at our discretion", but the FAQ promises a full refund
    for weather.
- **Suggested:** a small set of policies (Flexible, Moderate, Strict, like Boatsetter)
  that the app *applies*: refund % by notice period, weather → reschedule or credit,
  no-show → forfeit. The owner gets their share of anything forfeited. (See E1–E11.)

### ★ F9. The booking deposit vs a damage deposit
- **Today:** the field called "Security deposit" is actually the guest's first
  payment. There is no damage hold.
- **Suggested:** two separate things:
  - a booking deposit (part of the price)
  - a damage hold (a card authorization placed before the trip and released after),
    per boat

### ★ F10. Taxes, tips and the card fee ⚖️
- **Today:**
  - No sales tax: the column was dropped.
  - No gratuity, though the FAQ mentions "plus gratuity".
  - A 3.99% + $0.99 card fee on every card payment, debit included.
- **Suggested:**
  - Get a professional answer on Florida sales tax for charters.
  - Offer an optional gratuity that goes to the crew.
  - Either build the card fee into prices, or make it a legal surcharge (Stripe's
    rules: at most 3%, credit cards only, disclosed).

### ★ F11. Captains, crew and what kind of charter KOS sells ⚖️
- **Today:**
  - "Captain needed" and "crew required" flags, and a captain fee typed per booking.
  - Captains can't actually be activated (a bug).
  - No license or passenger-limit checks.
  - Instant Book offers "Self-Drive", while marketing says "every KOS charter is
    crewed".
- **Suggested:**
  - Crewed charters only. (Taking paying passengers usually requires a licensed
    captain; confirm with counsel.)
  - Decide who provides captains (KOS contractors vs the owner's own).
  - Enforce license type and the passenger limit for each boat.

### ★ F12. What holds a date?
- **Today:** only a paid (BOOKED) trip blocks the calendar.
  - Sent proposals and open checkouts hold nothing.
  - The blocks table exists, but nothing can write to it.
  - Turnaround time is checked by the app only, not the database.
- **Suggested:** these all block the date:
  - booked trips
  - **soft holds** (a sent proposal or a checkout in progress, which expire)
  - owner use
  - maintenance
  - weather
  - other platforms' calendars
  - per-boat turnaround

### ★ F13. Customers as people, not just bookings
- **Today:** each inquiry copies a name, email and phone. There's no customer record
  and no dedupe. A signed-in guest's inquiry loses its link to their account when
  staff price it (a bug).
- **Suggested:** a **Customer** record (contact) that every inquiry and trip belongs
  to. Repeat guests are recognized, and the account login is optional. Corporate
  clients and agents are customers too (see A10).

### ★ F14. Can a group split the payment? ○
- **Today:** one payer per booking.
- **Suggested:** not at launch, but design the trip so several payers are possible
  later. Bachelorette groups ask for this.

### ★ F15. Where and in what currency?
- **Today:** boats have time zones (Miami, plus Chicago, Nassau and Santo Domingo
  options) and a currency field. Owner pay is assumed to be USD.
- **Suggested:** USD only, Miami first. Remove multi-currency until there's a real
  market for it.

---

## Part 2: Detailed questions by area

### A. Leads and the sales pipeline
| # | Question | Today | Suggested |
|---|---|---|---|
| A1 ★ | Is every inquiry tied to a customer, deduped by email/phone? | New record every time | Yes (F13) |
| A2 ◆ | Do staff log phone, Instagram and WhatsApp leads in the app? | Those sources exist, but nothing records them | Yes: a 30-second "log a lead" |
| A3 ◆ | Who owns a lead? | Admin assigns; whoever prices it takes it | Decided 2026-11-02: admins claim and assign; a broker works only the leads assigned to them |
| A4 ◆ | Response-time target (the site promises 24 hours) | Promised, not tracked | Track first reply; alert after X hours |
| A5 ◆ | Why we lost a deal | Free text; "lost" looks the same as "cancelled" | A short list of reasons; a LOST state separate from CANCELLED |
| A6 ◆ | A signed-in guest's inquiry stays on their account | The link is dropped when priced (bug) | Always keep it |
| A7 ★ | Marketplace leads (Boatsetter, GetMyBoat): booked through KOS or through the marketplace? | Imported as KOS inquiries | Decide the channel policy (fees, who's the seller) |
| A8 ◆ | Spam protection on forms | None (the "reCAPTCHA" text is untrue) | Add it |
| A9 ◆ | Do brokers earn commission? | Removed | Decide. If yes, brokers are payees (F6) |
| A10 ★ | Travel agents, concierges and hotels who refer clients: commission? | Old agent columns, unused | Decide. If yes, they're customers with a commission rate |

### B. Proposals
| # | Question | Today | Suggested |
|---|---|---|---|
| B1 ★ | Options in one proposal (boat A or B, 4h or 6h)? | No | Yes; the guest picks one |
| B2 ★ | A saved history of each version sent | Edits overwrite | Yes |
| B3 ◆ | Proposal expiry | Never expires | After 7 days (or when the date sells) |
| B4 ◆ | Does a sent proposal hold the date? | No | An optional soft hold for 24–48h (F12) |
| B5 ◆ | Guest can accept, decline or ask for changes | Pay, or "request changes" | Add decline with a reason, to close the loop |
| B6 ★ | What a proposal includes | Price, boat, date | Plus inclusions (fuel, captain, drinks), the policy, and an e-signed charter agreement (replacing DocuSign/PandaDoc) |
| B7 ◆ | Staff can cancel a sent link | No | Yes |
| B8 ◆ | Who can discount, and how much? | Brokers re-price freely | Decided 2026-11-03: discounts are the KOS team's; brokers price at the rate card or above |
| B9 ◆ | Sending a changed proposal | Nothing re-sends automatically | A "send update" that shows the guest what changed |

### C. Pricing
| # | Question | Today | Suggested |
|---|---|---|---|
| C1 ◆ | How a boat is priced | Tiers by hours (2/3/4/6/8h) + custom price | Keep tiers + custom |
| C2 ◆ | Weekend, holiday and season prices | None | Simple rules (weekend +X%, holiday dates) |
| C3 ★ | Multi-day and term charters | Flag unused; inquiries only | Day/week rates; APA (an advance for provisions and fuel, common on big yachts) |
| C4 ◆ | Minimum hours and advance notice | Shown, not enforced | Enforced |
| C5 ◆ | Captain fee: included, a separate line, or paid at the dock? | Typed per booking (default $0) | Set per boat |
| C6 ◆ | Fuel: included or billed after? | Shown as text; review screen says "guest pays"; nothing charges it | Decide. If billed after, the app needs post-trip charges |
| C7 ◆ | Cleaning fee | A flat fee per boat on every quote | Keep, or fold into the price |
| C8 ★ | Add-ons: who provides them and who's paid? | Catalog + free text; all money to KOS | Catalog items with a cost and a vendor; margin tracked |
| C9 ◆ | Gratuity | None | Optional %, at payment, passed to crew (F10) |
| C10 ⚖️ | Sales tax | None | Professional answer (F10) |
| C11 ⚖️ | Card fee | 3.99% + $0.99 on all cards | Build into prices, or a legal surcharge (F10) |
| C12 ◆ | Discounts and promo codes | None | A discount line on the trip now; codes later |
| C13 ★ | Net rate + margin for every owner's boat | Only self-listed boats | One model (F5) |
| C14 ◆ | Rounding guest prices | Up to $5, self-listed only | Pick one rule for all |
| C15 ◆ | Currency | USD, with a currency field | USD only (F15) |

### D. Payments
| # | Question | Today | Suggested |
|---|---|---|---|
| D1 ◆ | Deposit: % or a fixed amount, and how much? | Optional fixed amount; terms say 50% | A % (25–50%), set by policy |
| D2 ◆ | When the balance is due | Any time; terms say 24h before | X days before (e.g. 7, or 30 for big charters) |
| D3 ◆ | Collecting the balance | A link, no reminders | Reminders; optional auto-charge of the saved card |
| D4 ◆ | Balance not paid on time | Nothing happens | An alert, then cancel per policy (deposit kept) |
| D5 ◆ | Payment methods | Cards, plus manual Zelle/cash/check; Affirm and Klarna on in Stripe | Card + ACH/wire for big trips; Zelle by exception; decide on Affirm/Klarna (they cost ~6%) |
| D6 ◆ | Card fee on payments made by other means | A waiver flag; repricing (this week) | Fee only on card payments, recorded per payment |
| D7 ○ | Split payments | No | Later (F14) |
| D8 ★ | Refunds issued in the app, by policy | Only in the Stripe dashboard | In-app refunds: the policy suggests the amount, finance approves |
| D9 ◆ | Credits (weather, reschedules) | None | Trip credit, valid 12 months |
| D10 ★ | Who is the seller (merchant of record) for owner-listed boats? | KOS for all | KOS. Confirm (F1) |
| D11 ◆ | A trip with $0 paid (VIP, corporate) | Allowed silently | Only with an explicit "pay later" and a reason |
| D12 ○ | Invoices for corporate clients (net 30) | The type exists, unused | Decide |

### E. Changes, cancellations and refunds
| # | Question | Today | Suggested |
|---|---|---|---|
| E1 ★ | One KOS policy, or one per boat? | Per-boat text, not applied | KOS standard policies + a per-boat choice (F8) |
| E2 ◆ | Refund by notice period | None | e.g. full refund minus fees over 14 days; 50% at 7–14 days; none under 7 days |
| E3 ◆ | Is the card fee refunded on a refund? | Refunds are typed amounts | Decide |
| E4 ◆ | Weather: who decides, and what the guest gets | Nothing; the FAQ promises a full refund | Captain/KOS decides; reschedule or credit; refund if no date works |
| E5 ◆ | Reschedules | Date edits overwrite the old date | A recorded change with any price difference; X free reschedules |
| E6 ◆ | The boat cancels (breakdown) | Swap supported; no penalty | Offer a swap or a full refund; owner penalty per agreement |
| E7 ◆ | No-shows | No status | NO_SHOW: money kept per policy |
| E8 ◆ | Changes after payment (more guests, more hours) | Re-pricing allowed; no record; no re-confirm | A change order with the price difference; the guest approves and pays |
| E9 ◆ | Owner's share when the guest forfeits | Fully taken back | The owner gets their share of forfeited money |
| E10 ◆ | Goodwill refunds after the trip | (This week, uncommitted) KOS pays; the owner keeps their pay | KOS pays unless the owner was at fault |
| E11 ◆ | Chargebacks after the owner was paid | The team is alerted | Per the owner agreement (take it from future pay, or KOS absorbs) |

### F. Owners
| # | Question | Today | Suggested |
|---|---|---|---|
| F-1 ★ | An owner agreement (rates, payout timing, cancellation share, insurance, damage) | None | E-signed at onboarding |
| F-2 ★ | Do owners approve each booking? | The copy says "owner approval required"; owners never see requests | Owner-run boats approve within X hours; KOS-managed boats don't need to |
| F-3 ◆ | Owners block their own dates | "Contact the team"; staff can't block either | Blocks in the portal (F12) |
| F-4 ◆ | What owners see (guest name, guest count, price) | No guest identity or price | Decide (privacy vs running the trip) |
| F-5 ◆ | Payout timing | 24h after the trip, daily | Keep, or weekly |
| F-6 ◆ | Payout methods | Direct deposit + Zelle | Direct deposit by default |
| F-7 ◆ | Monthly statements and 1099s | An Earnings tab | Monthly statement; 1099s through Stripe |
| F-8 ◆ | Edits after approval (prices) | Go live without review | Price changes are reviewed again |
| F-9 ◆ | Can managers see money? | "No money", yet they see and set rates in the listing editor | Decide, and make it consistent |
| F-10 ◆ | Insurance | A warning only | Expired insurance = can't be booked |
| F-11 ◆ | Damage claims | None | A process + the damage hold (F9) |
| F-12 ★ | KOS-owned boats vs "owner not set up yet" | Both sit in the KOS Yachts account | Separate them: KOS-owned is a fact; a real owner who hasn't set up gets an owner record without a login |
| F-13 ◆ | Owner share of add-ons, captain fee, cleaning | None | Confirm none |

### G. Captains and crew
| # | Question | Today | Suggested |
|---|---|---|---|
| G1 ★ | Employees, contractors, or provided by the owner? | Profiles + assignment | Decide (F11) |
| G2 ★ | How captains and crew are paid | Only cost lines | Pay per trip/hour + tips, as payees (F6) |
| G3 ⚖️ | Licenses: type per boat, expiry, checked at assignment | Fields exist, no checks; captains can't be activated (bug) | Enforced |
| G4 ◆ | A captain can't be on two trips at once | No check | Checked |
| G5 ◆ | Crew needed by boat size or guest count | Manual | A rule per boat |
| G6 ○ | Captains use the app (upcoming trips, check-in, incident reports) | Profiles only | A captain view |
| G7 ⚖️ | Self-drive (bareboat) offered at all? | Instant Book offers it; the copy says never | Crewed only (F11) |

### H. Boats and availability
| # | Question | Today | Suggested |
|---|---|---|---|
| H1 ★ | What blocks a boat | Booked trips + other calendars | Everything in F12, enforced by the database |
| H2 ◆ | Turnaround between trips | 30 min, checked by the app only | Per boat, enforced |
| H3 ◆ | Operating hours and trips per day | 06:00–20:00, enforced in the browser only | Per boat, enforced on the server |
| H4 ⚖️ | Passenger limit | Browser only | Enforced on the server, using the boat's legal limit |
| H5 ◆ | Where trips leave from; delivery | A location label + free-text pickup | A marina per boat; pickup options with fees |
| H6 ◆ | What KOS sells (jet skis? houseboats?) | 8 categories | Trim to what's real |
| H7 ★ | Instant Book: which boats, which guests, deposit or full? | A per-boat switch; signed-in guests; 100% | Decide (F1) |
| H8 ◆ | Two-way calendar sync with Boatsetter/GetMyBoat | Import only; our export feed includes guests' emails and phones | Export busy times without personal details |
| H9 ◆ | Reviews | None, yet the map shows a fake "4.9 (183)" | Remove the fake; collect real reviews after each trip |

### I. Guests, communication and consent
| # | Question | Today | Suggested |
|---|---|---|---|
| I1 ◆ | Is an account needed to book? | Mixed (quote forms no; boat inquiry and Instant Book yes) | One rule |
| I2 ★ | Every message the guest gets | Inquiry received, proposal, payment received, confirmation | Add: payment reminder, balance due, trip details 48h before (the FAQ promises it), day-of, thank-you + review, cancellation, refund, reschedule |
| I3 ⚖️ | SMS consent and STOP handling | Texts ignore the consent box; no STOP | Record consent; handle STOP/HELP |
| I4 ⚖️ | Marketing consent | Booked guests added automatically; accounts opted in by default | Decide opt-in vs opt-out; record consent (decided 2026-12-23: opt-out for email, BUSINESS-RULES 14.2) |
| I5 ◆ | Liability waivers | WaiverForever, outside the app | Linked per trip; track who signed |
| I6 ★ | Charter agreement signed by the lead guest | None (the terms mention one) | E-sign inside the proposal (B6) |
| I7 ◆ | Passenger list (names, minors) | None | Collected before the trip |
| I8 ○ | Special requests → an ops checklist | Free text | Later |
| I9 ◆ | Guest self-service (cancel, reschedule) | "Request changes" on the proposal only | Requests from their profile; staff approve |
| I10 ◆ | KOS Points (loyalty) | A placeholder shown live on profiles | Remove until it's real |
| I11 ○ | A customer history (calls, messages, notes) | Booking notes only | Later (F13) |
| I12 ⚖️ | Privacy: deletion, export, cookies | Accounts with bookings can't be deleted; analytics load with no consent | Fix |

### J. Staff and permissions
| # | Question | Today | Suggested |
|---|---|---|---|
| J1 ★ | Which staff jobs exist? | Admin, broker, captain, crew | Admin, sales, operations, finance, captain, crew |
| J2 ★ | Can one person hold several roles? | The login supports several, but staff can only be given admin or broker | Yes (a captain can also be a guest or an owner) |
| J3 ◆ | Who can refund, waive fees, discount, book without payment, confirm? | Brokers can book unpaid and confirm | Tighten per job |
| J4 ◆ | Two-factor sign-in for staff | None | No one (Luke, 2026-11-02) |
| J5 ◆ | A log of who did what with money | Partly (timeline events) | Every money action logged |

### K. Reporting and accounting
| # | Question | Today | Suggested |
|---|---|---|---|
| K1 ⚖️ | When revenue counts (booked, paid, or sailed?) | By the month the trip sails | Ask the accountant |
| K2 ◆ | What "booked" means on the dashboard | Booked + sailed (uncommitted this week) | Confirm (F4) |
| K3 ◆ | Export to QuickBooks | None | A monthly export of payments, payouts and fees |
| K4 ◆ | Numbers Luke wants weekly | A dashboard | Bookings, revenue, conversion, boat use, owner payouts, balances due |
| K5 ◆ | Time zone for reports | Admin uses UTC; the owner portal uses the boat's | Miami time |
| K6 ◆ | Deposits kept on cancelled trips | Left out of revenue | Counted |

### L. Legal and compliance ⚖️ (one session with a lawyer and an accountant covers most of these)
- **L1 Sales tax:** Florida sales tax on charters (F10).
- **L2 Card surcharge:** the rules (F10).
- **L3 Passengers for hire:** U.S. Coast Guard requirements: licensed captains, the six-passenger limit and inspected boats (F11).
- **L4 Insurance:** owner's, KOS's, or per trip (Boatsetter uses Buoy).
- **L5 Messaging consent:** SMS consent rules (TCPA) and email marketing rules (CAN-SPAM).
- **L6 Privacy and cookies.**
- **L7 Public policies:** the terms, cancellation and privacy pages must say what the app actually does (Part 3).
- **L8 1099s:** for owners and captains.

---

## Part 3: What the app promises but doesn't do

Each needs one of two answers: build it, or change the words.

1. **Deposits.** "A 50% deposit is required", with the balance 24 hours before (the terms and cancellation pages). The app's deposit is optional and fixed, there's no due date, and Instant Book takes 100%.
2. **Confirmation.** "Confirmed only once full payment is received". Staff can confirm at $0.
3. **Refunds.** The boat pages promise "full refund up to" tiers, and the FAQ promises a full refund for weather. The terms say "at our discretion", and nothing calculates refunds.
4. **Approval.** "Owner approval required" and "if the request is approved": there's no approval step, and owners never see requests.
5. **Owner dates.** Owners are told "to block dates, contact the team", but staff can't block dates either.
6. **Insurance.** "Update the policy so the boat stays bookable": expired insurance blocks nothing.
7. **Listing prices.** "The team confirms the prices before your boat goes live": later price edits skip review.
8. **Managers.** "No money" for managers, yet they see and set owner rates in the listing editor.
9. **Owner's guest price.** "Guests pay $X" on the owner's pricing step leaves out cleaning and the card fee.
10. **Self-drive.** "Every KOS charter is crewed", yet Instant Book offers "Self-Drive".
11. **Fuel.** "Fuel: guest pays" on the review screen: nothing charges it.
12. **Commission.** "15–30% commission" in marketing: nothing stores a percentage.
13. **Security deposit.** It's labeled as a hold, but it's actually the first payment.
14. **Account link.** "This request will be linked to your account": pricing unlinks it.
15. **Refund button.** "Refunds are handled on the payments card": there's no in-app refund.
16. **Spam protection.** "Protected by reCAPTCHA": there's no captcha.
17. **Holds.** "Held for 10:00" on the boat inquiry: nothing is held.
18. **Messages that don't exist:** "Trip info 48 hours prior", "arrival instructions", "a receipt is in your inbox" (sometimes skipped), "saved cards", "used on invoices".
19. **Reviews.** Map pins show "4.9 (183)": there are no reviews.
20. **SMS.** Texting opt-in and STOP/HELP handling are described in the terms and privacy pages; texts ignore consent and there's no STOP handling.
21. **Marketing consent.** "With your consent": guests are added automatically, and the pre-ticked "Email me offers" switch saves nothing.
22. **Cookies.** "Accept or decline": the banner only closes, and analytics always load.
23. **Deletion.** "Deletion on request": accounts with bookings can't be deleted.
24. **Charter agreement.** "Vessel-specific agreement" and "plus gratuity": neither exists.
25. **Contact page.** It promises an inquiry form (there isn't one). "Book a meeting" still goes to the old GoHighLevel tool.
26. **Loyalty.** KOS Points ("never expire") are shown live, but are placeholders.

---

## Part 4: An honest read of today's model

**Built right, and should survive:**
- Guests can book without an account.
- Money in cents (mostly).
- A database-level guard against double-booking.
- Times stored correctly and shown in the boat's time zone.
- Owners as accounts separate from logins.
- Stripe Checkout for guests and Stripe Connect for owners.
- The data-layer door (permission checks in one place).
- The stack itself.

**Where the model fights the business:**
1. **One booking record does five jobs:** lead, proposal, trip, payment and operations, in about 45 columns. Most of the special cases come from this.
2. **Multi-boat trips are separate bookings glued by a group**, so payments, totals, cancellations and refunds have to be patched for "party" cases in many places (F2).
3. **The owner's pay is a "cost line"**, mixed in with fuel and dockage, instead of a contract amount (F6).
4. **The card fee is one number per booking**, but it's charged per payment, so mixed payments need workarounds (D6).
5. **"Deposit" means two different things** (F9).
6. **Policies are sentences**, not rules the app applies (F8).
7. **"Booking type" mixes three things:** where the lead came from, what kind of trip it is, and how it was booked.
8. **`booking_ops`** is a leftover from the old spreadsheet: overrides, cached totals and unused agent columns.
9. **Boat prices and fees are stored in dollars as decimals**, while everything else is in cents.
10. **Roles are narrow.** A login can hold several roles, but staff can only be given admin or broker, and captains can't be activated (a bug).
11. **Two business models half-built at once:** concierge and marketplace (F1).

**My recommendation:** keep the stack and most of the app, and redesign the core:
customers, inquiries, proposals, trips with boat legs, payments, payees, policies and
availability holds. This is a new data model with migrations, done in phases. It isn't
a new codebase: the parts listed as "built right" carry over.

---

## Part 5: The process from here

_Progress (2026-10-21): step 1 is answered. Steps 2 and 3 are drafted in
`docs/BUSINESS-RULES.md` and `docs/DATA-MODEL.md`, waiting for sign-off._

1. **Settle the foundations (F1–F15)** in one working session with Luke, and mark the
   policies.
2. **Business rules:** I write `docs/BUSINESS-RULES.md`, the answers in plain language
   (the trip lifecycle, money, policies, roles). You and Luke sign off.
3. **Target data model:** entities, states and money flows, with a diagram. You sign
   off.
4. **Gap analysis:** for each area, keep, reshape or rebuild, with the cost and the
   order.
5. **Architecture and migration plan:** `docs/ARCHITECTURE.md`, rewritten for the new
   model.
6. **Build in phases.** Each phase ships behind the same app, with tests for the money
   rules from the start.

**Meanwhile:**
- This week's uncommitted changes stay parked (not committed, not pushed).
- The database connection and the single payment path will probably carry over.
- Only urgent fixes go in until step 3 is done.
