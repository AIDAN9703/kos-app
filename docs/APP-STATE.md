# KOS Yachts: the state of the app

_Last checked: **2026-12-30** for the gaps closed after KOS-1054 (sections 5 and 11),
**2026-12-26** for bank debit switched off (sections 4, 5 and 16),
**2026-12-25** for regions and for whose clock a time is on (sections 1, 3
to 12, 14 and 15), **2026-12-23** for discount codes (sections 1, 3, 4, 5, 10, 11 and 13) and
for marketing email and the Mailing list (sections 1, 4, 8, 9, 10, 11, 12, 14 and 16),
both live since that evening, **2026-12-22** for the cutover, which ran that night
(sections 1 and 16.8),
**2026-12-22** for the marketing area (sections 8, 9, 10 and 11),
**2026-12-19** for the boat and trip counts (sections 13 and 15),
**2026-11-18** for Financials, Today's Business panel and the trip
figures the reports read (sections 1, 5, 9, 11, 13 and 16), **2026-11-10** for money out waiting on a super admin (sections 1, 6, 10
and 13), and for every booking asking the owner (sections 1, 4, 6, 7, 11 and 13),
**2026-11-09** for owner setup and invites (sections 1, 6 and 10), and
for what owners see of the guest (sections 1 and 6),
**2026-11-07** for messages on trips (sections 1, 4, 8, 9, 11 and 14),
**2026-11-06** for signing in (sections 1, 4, 8, 10, 11 and 14), and
for adding brokers, captains and crew and deleting people (sections 1, 10, 11, 13 and 14),
**2026-11-05** for brokers and their clients (sections 3, 5, 7, 8, 10, 11 and 13),
**2026-10-27** for what waves 3, 4 and 5 of `docs/PORTALS.md` changed, **2026-10-26**
for waves 0, 1 and 2, and **2026-10-23** for the rest, against the code on branch `dev` (the folder
`/Users/aidan/kos-app`) and the Neon `dev` database. Claims here were
checked in the code, not assumed. Update the date when you check again._

**How to read it**
- It says what the app does now, for someone who knows the business. "Rule 8.1" means
  `docs/BUSINESS-RULES.md` rule 8.1.
- How the code is built is in `docs/ARCHITECTURE.md`. The tables and the data move are in
  `docs/SCHEMA.md`. The to-do list is `docs/BACKLOG.md`.
- "Staff" means admins and brokers. "Luke #4" means item 4 in BUSINESS-RULES section 16.

---

## 1. Where things stand

- **The rebuild is done, and live since 2026-12-22.** Every screen, route, email and
  scheduled job runs on the new model: customers, inquiries and trips. The old booking
  code is deleted.
- **It is live.** www.kosyachts.com runs the rebuilt app from `main` on the production
  database, since the switch-over night of 2026-12-22 (section 16.8). The database is at
  0114 since 2026-12-30, and `main` and `dev` are the same code as of that release. The
  copy from just before it is the Neon branch `pre-update-20261230` (the one before,
  `pre-marketing-20261223`).
- **Going live is one command since 2026-12-30:** `npm run release` moves `main` forward
  to `dev` once the checks passed and the dev site built, and the live build applies any
  pending migration before the new code is live (`scripts/release.ts`,
  `migrate.ts deploy`; `docs/WORKING-TOGETHER.md`, "Going live").
- **The release of 2026-12-30** carried everything built since 2026-12-23: the four
  items below, bank debit off and the fixes after KOS-1054 (section 5), boats that load
  as you scroll, the Size and Budget chips, the rebuilt experience pages, the one sign-in
  with a name and a phone number on every guest account (section 4), prices shown before
  the service fee (rule 4.1), and "Captain and crew selection included" (rule 4.2a). The
  pre-check found no trip to confirm and no boat that would leave the site: the 83 boats
  with no region were hidden already.
- **Marketing is live since the evening of 2026-12-23:** discount codes (sections 4, 5 and
  11), marketing email for everyone who gives their email (rule 14.2; sections 4, 8, 9 and
  11), and campaigns with a code, a calendar with planned social posts, and results (rules
  14.7 and 14.8; section 11). No campaign has been sent from the live app yet: what to do
  before the first one is in BACKLOG section 7.
- **The welcome email is live and off** (rule 14.6; sections 8 and 9).
  Changing its words (section 11) is live since 2026-12-30 (migration 0111).
- **Idea Studio, the KOS Agent's button and publishing through Buffer are live since
  2026-12-30** (rules 14.8 and 14.10; section 11; migration 0113). Publishing stays off
  until Buffer's key is set.
- **Texts are live since 2026-12-30 and wait for a number** (rules 14.1 and 14.9;
  sections 8 and 11; migration 0112). Nothing is sent until then. The Twilio steps are in
  BACKLOG, "Texts".
- **Regions as rows staff add are live since 2026-12-30** (rule 1.5; sections 7 and 11;
  migration 0114). Hamptons, Bahamas and Dominican Republic came switched off. Still to
  do in the admin: turn on the ones KOS sells, give the 83 hidden boats with no region
  theirs and put them live, and move the Sag Harbor, East Hampton and Montauk boats into
  Hamptons: until that's done they show under Connecticut (BACKLOG section 1).
- **What has been checked**
  - On 2026-10-23, after the old code was deleted and the cleanup that followed:
    typecheck passes, lint has no errors (3 warnings), and all 1,189 unit tests in 80
    files pass. The build last ran on 2026-10-27, for PORTALS wave 5.
  - The database tests (124 in 28 files, last run 2026-10-27 for wave 5) cover the
    money and messaging paths:
    - a payment recorded twice, two guests on one slot, an Instant Book that expires, a
      refund that fails, a Zelle payment below the deposit, owner pay after a
      cancellation, and a payment that confirms the trip
    - since wave 2: Cancel and refund, sending the balance link, free boats, Reply,
      captain notices, and what a broker sees on a trip page
    - since wave 3: the Set owner sheet's save (a new owner, a sale, a correction, the
      approval and the nets)
    - since wave 4: owner confirmation (the ask, quiet hours, short notice, the
      reminder and the deadline, a yes, a no, a late yes, the link, AUTO, asking again
      on a change), what staff see of it, and the owner portal's saves
    - since wave 5: Money (hand refunds, the Report, the Stripe check), commissions
      (freezing, locking, paying), the broker portal's reads and refusals, the
      escalation and the other automations, region off, broker history, search by
      amount, and the owner portal's doors (Open as owner, Tell KOS, the statement, the
      policy's link)
  - The data move was rehearsed on throwaway copies, with made-up hard cases and without.
    On the `dev` database, money per month matches before and after.
- **What hasn't**
  - Aidan and Luke haven't walked every screen yet (`docs/TRIAL-GUIDE.md`). The UI pass
    opened every admin, broker and owner page on 2026-10-28, and four payment cases were
    clicked through on 2026-12-18 (section 16.1).
  - Of the smoke pass, the quote to paid and confirmed and the Instant Book passed on
    2026-12-18 (section 16.1). The Zelle payment is still to do.
  - Production's data was read for the first time on 2026-12-18: the rehearsal on a copy
    of production passed (section 16.1). The read-through with Luke, the click-through
    on a kept copy and the way back on a copy of production are still to do.
- **Wave 0 of the portal redesign is built** (`docs/PORTALS.md` 13.1, 2026-10-26).
  - A payment now confirms the trip when every boat already has its owner's OK and a
    captain, unless a captain is double-booked. Reopening a Lost trip clears the owners'
    OKs.
  - Owners are paid on the local day after the trip, by date.
  - The staff member on a deal is "Assigned", not "Owner". The top bar's pills always
    show their names. A new boat needs an owner.
  - Migration 0090 renames the house record **KOS fleet** and turns Greece off.
  - Every scheduled job and the Stripe webhook have now run against `dev` (section
    9).
  - The gate: typecheck passes, lint has no errors (3 warnings), and 1,236 unit tests in
    86 files pass. The 14 database tests passed on a throwaway copy.
- **Wave 1 is built too** (`docs/PORTALS.md` 13.3, 2026-10-26). It's the admin's new
  shape (section 11):
  - six pills (Today, now Dashboard, Trips, Calendar, Boats, People, Money), with search,
    +, the bell and the gear (Settings)
  - Today with Needs you (since 2026-11-19 the Dashboard; Needs you is the bell's)
  - People in place of Customers, Users and Owners
  - Money with To collect and To pay
  - Every old admin URL redirects.
  - The gate: typecheck passes, lint has no errors (3 warnings), and 1,401 unit tests in
    101 files pass, and all 16 database tests pass. Nobody has opened the new screens in a
    browser yet.
- **Wave 2 is built too** (`docs/PORTALS.md` 13.4, 2026-10-26):
  - Trips is one list over leads and trips, with lanes and a Next column (section 3).
  - the lead face, one New door, and Reply by email or text from the app
  - the trip page's new header and the money card, in the words KOS keeps and KOS net
    (section 5)
  - one Cancel and refund dialog, and Send the balance link
  - Calendar as boats × days, with Find a free boat (section 7)
  - a captain picker that shows who's free, and captain notices (section 8)
  - The gate: typecheck passes, lint has no errors (3 warnings), 1,638 unit tests in 123
    files pass, and all 36 database tests pass. No migration was added. Nobody has opened
    the new screens in a browser yet.
- **Wave 3 is built too** (`docs/PORTALS.md` 13.5, 2026-10-27):
  - one boat page with every block on it, and the old edit, calendar and create pages
    redirect (section 11)
  - the New boat and Set owner sheets, and ops filters on the Boats list
  - Migration 0091 stores how an owner answered (sections 6 and 13). Its Ask or
    Pre-approved setting was dropped by 0098 (2026-11-10).
  - **Not done:** the owner move. Luke's list isn't in, so no boat moved and no invite went
    out.
  - The gate: typecheck passes, lint has no errors (3 warnings), 1,667 unit tests in 125
    files pass, the build passes, and all 43 database tests pass. Nobody has opened the
    new screens in a browser yet.
- **Wave 4 is built too** (`docs/PORTALS.md` 13.6, 2026-10-27):
  - Owner confirmation: owners of Ask boats are asked by email (and text, if they agreed),
    answer by a link at `/o/[token]` or in the portal, and the guest pays only after the
    yes (section 6)
  - what staff see of it: the owner line, Answer for, Ask again, Offer another boat, and
    Needs you rows for a no or no answer
  - the owner portal rebuilt in glass: Overview with Waiting on you, Charters with
    Requests and a charter page, the boat page's tabs, and Earnings (section 6)
  - Migration 0092 stores the insurance policy's document (section 13).
  - **Not done:** no real owner has been asked, and no smoke pass ran.
  - The gate: typecheck passes, lint has no errors (3 warnings), 1,789 unit tests in 134
    files pass, the build passes, and all 67 database tests pass. Nobody has opened the
    new screens in a browser yet.
- **Wave 5 is built too** (`docs/PORTALS.md` 13.7, 2026-10-27), with most of what waves 0
  to 4 left:
  - Money's four tabs: To collect with Send link, To pay with guests' hand refunds and
    the Stripe balance check, Commissions, and Report with a CSV (section 11)
  - commissions frozen at booking, locked at the end, and paid by Zelle or payroll
    (section 5). Migration 0093 stores the lock (section 13).
  - the broker portal: Trips, Calendar and Earnings, with search, + and the bell
    (section 11)
  - automation: a no escalated after 4 working hours, stale leads closed, marketplace
    leads assigned, late jobs flagged, the Auto and Owner chips, "Owner asked" holds
    (sections 8 and 9)
  - the owner portal's leftovers: Open as owner, the statement download, Tell KOS and a
    private insurance policy (section 6)
  - region off refusing new records, broker edits in the history, search by amount over
    every trip, and the assistant on the new lanes
  - **Not done:** no real person was messaged, and no smoke pass ran.
  - The gate: typecheck passes, lint has no errors (3 warnings), 1,917 unit tests in 150
    files pass, the build passes, and all 124 database tests pass. Nobody has opened
    the new screens in a browser yet. `docs/TRIAL-GUIDE.md` is the walk-through.
- **Each client belongs to their broker** (2026-11-05, BUSINESS-RULES 2.6, 5.2 and
  13.3):
  - a guest is KOS's or one broker's client, and every new trip or lead for a broker's
    client is assigned to that broker, whoever makes it; only a super admin moves one
    to or from a broker, or moves a client
  - the commission goes to the broker the trip is assigned to; the team never earns
  - the broker portal's Clients pill with Add client, and a calendar where everything
    that isn't theirs reads "Busy" (section 11)
  - for the team: a guest's Broker row on their page, a Broker tag on Trips, and the
    assign picker's rules (sections 3 and 11)
  - Migration 0095 adds the link and fills it from the trips' history (section 13).
  - **Not done:** nobody has opened the new screens in a browser.
- **Signing in takes each person to their own area** (2026-11-06, BUSINESS-RULES 2.2
  and 2.4; section 10):
  - admins to the admin, brokers to the broker portal, owners to the owner portal,
    captains to their dashboard, everyone else to their profile; a page they were on
    the way to comes first
  - new admins, brokers, captains and crew get a set-up email: they sign in with a code,
    and a password is optional. Choosing one signs them straight in.
  - one message for a deactivated person, whichever way they try
  - sign-up takes a one-letter name and no phone, and email codes are limited per
    address, so an office isn't blocked
  - Your profile in the admin and broker menus, the captain dashboard in the menus, a
    403 page that links to your own area, " | KOS Yachts" once in each tab title, and
    "Send a new code" for text codes
  - No migration.
  - **Not done:** nobody has opened it in a browser. A deactivated person's Google
    sign-in and anything by text can't be tried on the trial.
- **Adding brokers, captains and crew, and deleting people** (2026-11-06,
  BUSINESS-RULES 2.4 to 2.6, 12.4 and 13; sections 10 and 11):
  - every broker signs in: Add person > Broker (super admins) makes the login, the
    outside broker record at a required rate, and the set-up email; an older broker
    record with no login and that email becomes theirs; an email that's already a
    login's is refused, pointing to that person's page
  - the Broker panel on a broker's page: rate and Zelle (super admins), owed and paid
    this year as Money > Commissions works them out, and their clients. Broker rates is
    a read-only list. Team or Outside is gone from Add person, the Brokers pill and
    Broker rates; Commissions' panels still tag an older team record.
  - Make a captain asks for notes only; a trip still needs the license expiry. Stop
    being a captain or crew, in the ⋯, takes them off their upcoming trips after a
    warning.
  - crew have a Crew trips page and land on it
  - Delete on a guest record, a login and a broker record with no login, only with
    nothing on them; Deactivate and Reactivate on a broker record with no login
  - No migration (0096, the first sign-in, came just before). The clean-up of the
    trial's test people is written but not run (section 13).
  - The gate: typecheck passes, lint has no errors (3 warnings), 2,414 unit tests in
    215 files pass, and all 297 database tests in 44 files pass on a throwaway branch
    (`automation-notices.test.ts` on a fresh one: its escalation tests time out on a
    branch that already holds two full runs' rows).
  - **Not done:** Aidan and Luke haven't tried it (`docs/TRIAL-GUIDE.md` section 6,
    steps 14 to 20).
- **Messages on trips** (2026-11-07, `docs/PORTALS.md` 3.6, 5.1 and 9.3, ARCHITECTURE
  7.1; sections 4, 8, 9 and 11):
  - each trip has a conversation between its guest and the KOS team: the admins, and the
    broker the trip is assigned to. The guest writes in Messages in their profile (two
    panes on a computer, a full-screen thread on a phone; their trip's page shows the
    newest message and links there); the team on the trip page's Messages panel or in
    Messages. Admins have Messages beside the bell, brokers the same for their trips,
    guests Messages in their profile, each with an unread count.
  - the trip's key updates post into the thread for the guest: quote sent, a new price,
    payment received, booking confirmed, a new time, a new boat, the captain, cancelled.
  - an email when something waits 10 minutes unread, at most hourly per trip: "You have a
    new message about your trip KOS-1005" for the guest; "New message about KOS-1005" for
    the trip's assignee or the team alert address.
  - live with Neon Realtime where the database branch has it; elsewhere an open thread
    or list reads its messages again every 8 seconds (nothing else on the page) and
    after each send, and the counts every minute.
  - migration 0097 (two new tables), applied to the trial since.
  - The gate: typecheck passes (unused code: only `_PayloadsAreJson`), lint passes on
    the changed files, 2,457 unit tests in 219 files pass, the build passes, the schema
    check finds no drift, and 109 database tests in 9 files pass on a throwaway branch:
    messages (19, `test/db/chat.test.ts`, the nudge job on a fixed clock, its claim, the
    poll, and sealing with a made-up Realtime secret), the broker leak checks (with
    messages), and the broker doors, automation, owner confirmation, money, cancel,
    account email and broker trip page files. One automation test ("goes to every
    admin") needed a longer timeout there: it emails every admin on the branch, and
    repeated runs had left about 146 of them.
  - **Not done:** Realtime isn't enabled on `dev` yet, so nothing has streamed for
    real. Nobody has opened it in a browser, and Aidan and Luke haven't tried it
    (`docs/TRIAL-GUIDE.md` section 7).
- **Owner setup and invites** (2026-11-09, Batch 6 of the people and roles plan;
  BUSINESS-RULES 2.3, PORTALS 4.4, 7.3, 9.7 and 9.8; sections 6 and 10):
  - New owner and Set owner ask for basic details only: how the owner is paid is
    optional (Luke's D1). **Send invite** (on) shows once an email is typed, so the
    owner is invited straight away; New owner invites too now.
  - the company's contact email gets every request even after people join, without the
    pay once someone has (Luke's A11)
  - on a phone, the owner face shows Team first until someone joins
  - the invite page offers every way in: a code to the invited email (the default),
    Google, a code by text, a new password with the invited email (shown partly
    hidden), or a password sign-in with Forgot password, whose link comes back to the
    invite. Each comes back to the invite and joins straight away. Signed in as someone
    else: "Not you? Sign out".
  - No migration.
  - The gate: typecheck passes, lint passes on the changed files, 2,518 unit tests in
    225 files pass, the build passes, and the full database suite (47 files, 329 tests)
    passes on a throwaway branch (`test/db/owner-invite.test.ts` new: New owner's invite,
    a password sign-up and an emailed code from the invite that then join, someone else
    signed in, and Forgot password's link back to the invite). The owner, money and
    sign-in files (12 files, 112 tests) passed again after the contact phone's text
    stopped showing the pay once someone has joined.
  - **Not done:** nobody has opened the new invite page in a browser, and Aidan and Luke
    haven't tried it (`docs/TRIAL-GUIDE.md`). The data move (boats from KOS fleet to
    their real owners) is still a task for the team, with no code.
- **What owners see of the guest** (2026-11-09, Batch 7 of the people and roles plan;
  Luke's A2; BUSINESS-RULES 11.5, PORTALS 4.3, 7.3, 9.10 and 9.11; section 6):
  - Owners and Managers see the guest's name, email and phone and the trip price on the
    charter page (a new The guest panel), the request cards and every request email;
    the charter list and the boat's calendar name the guest. Only on charters the owner
    is part of (`ownerOnCharter`: asked, answered or booked).
  - The answer link shows the guest's first name only, with no contact or price. Texts
    are unchanged.
  - The Manager role reads "Boats, calendar and charters. No payouts or earnings."
  - No migration.
  - The gate: typecheck passes, lint passes on the changed files, 2,522 unit tests in
    225 files pass, the build passes, the schema check finds no drift. The full database suite on a
    throwaway branch: 330 of 332 tests in 47 files passed. The other 2 (the 4-hour
    automation test and a guest-box search that matched an earlier run's client) passed
    alone on a fresh branch. New: what owners see of the guest in
    `test/db/owner-portal-doors.test.ts` (3 tests), and the guest in the owner emails in
    `test/db/owner-confirmation.test.ts`.
  - **Not done:** nobody has opened it in a browser (`docs/TRIAL-GUIDE.md` step 24).
- **Money out waits for a super admin** (2026-11-10, Batch 9 of the people and roles
  plan; Luke's B37, B39, B42; BUSINESS-RULES 2.6, 11.2, 11.9; PORTALS 8.1–8.7, 9.7, 9.9,
  9.12, 10.1; sections 6 and 10):
  - **Release.** An owner's direct deposit goes only after a super admin presses Release on
    that trip boat, once the trip is over (Money > To release, Needs you, the owner face).
    The daily run sends only released pay. A release stands while the pay is as it was:
    deciding owner pay again, or the boat moving to another owner, needs a new one. For
    Zelle, Mark sent is the release; what a card payment already put in a Zelle owner's
    Stripe balance is released to their bank like direct deposit.
  - **Approve.** A new or changed Zelle or bank, an owner's first included, waits for a
    super admin's Approve on the owner face (a Needs you row, Now). Until then nothing is
    released to it and Mark sent can't record a Zelle to it; pay released before a bank
    changed waits, and the run's alert says why. Owners and admins can enter details,
    never approve them; any admin can now change an owner's Zelle. Approve takes only
    what it shows, so a bank Stripe can't pay out to yet waits for its own.
  - **Commission** is a share of the trip price (what the guest pays before tax), about
    10%, per broker, instead of a share of KOS keeps. Rows written before 0099 keep their
    basis and say so; the words come from one constant.
  - The owner's Earnings says each charter is paid "once KOS releases it" (not "the day
    after each charter"), and its next payout counts only released charters.
  - Migration 0099 (trial only): the Release on `trip_boat`, what was approved on
    `owner_account`, and `commission.basis` (the one existing row stays KOS keeps).
  - The gate: typecheck passes, lint has no errors (3 warnings), 2,557 unit tests in 226
    files pass, the build passes, the schema check finds no diff or drift, and the full
    database suite on a throwaway branch passed 337 of 340 tests in 48 files; the 3 others
    (the 4-hour automation test, a guest search that matched an earlier run's trip, and
    a history line's old words, fixed) passed on a fresh branch. After the review's
    fixes, the money, owner and payment files passed again on a fresh branch. New:
    `test/db/owner-payout-release.test.ts`. Committed as 234d32b6; 0099 is applied to
    `dev`.
  - **Not done:** nobody has opened it in a browser (`docs/TRIAL-GUIDE.md` step 26).
- **Financials, and the figures the reports read** (2026-11-18; sections 5, 9, 11 and
  13):
  - Money's fourth tab is **Financials**, in place of Report: a month, a year or all time,
    by when trips sail, as one statement (All trips, Owners' boats, KOS fleet), then by
    trip, month or year; money in; bookings by source; commissions by broker; the boats;
    and **Right now** (what guests owe, what's held for trips still to sail, what has gone
    to their owners, what should be on hand, and what's owed to each owner). A super admin
    also sees **Company**: other income and overhead, entered once on a day or every month,
    and the company take. Export CSV for any period.
  - Today's side column started with **Business** (this month's trips and KOS net, the
    company take, trips booked in the last 7 days, what should be on hand); since
    2026-11-19 the Dashboard (section 11) reads the same pieces as Financials.
  - Each trip's money is kept worked out in a table for the reports (section 5), so they
    add trips up instead of loading every trip. The Dashboard, To collect, the Trips
    list's money, search by amount, a person's trip totals and commissions read it too.
  - `trip.booked_at` records when a trip was booked, for bookings by source.
  - Migrations 0103 to 0106, applied to the trial (section 13).
  - **Not done:** nobody has opened Financials or the Business panel in a browser, as a
    super admin or as an admin. `npm run db:rehearse` now runs the whole chain to the
    figures' fill and check (2026-12-13, SCHEMA §11). On 2026-12-18 it also passed on a
    copy of production, ending "All current." (section 16.1).
- **What's left** is in sections 14 to 16: what isn't built, the questions for Luke, the
  lawyer and the accountant, and the cutover.

---

## 2. The model in plain words

- **Customer.** Anyone KOS deals with has one record: guests, people who only asked, and
  the marketing list. It's found by email or phone, so a repeat guest is recognized
  (rule 2.1). An account links to its customer through a verified email. A guest is
  KOS's, or one broker's client (rule 2.6).
- **Inquiry.** A question, not a booking (rule 5.1). It is New, Replied, Converted or
  Closed.
- **Trip.** What KOS sells. It has one customer, one price, and one or more **boats**.
  Each boat on a trip has its own time, guest count, captain, crew, owner and owner pay
  (rule 7). Trips are numbered: KOS-1042. A trip or an inquiry is assigned to an admin,
  or to the guest's own broker (rule 5.2).
- **Price lines.** A trip's price is a list of lines: charter, cleaning, add-ons, other,
  a code, a discount, one service fee line, and refund credits (rule 4).
- **Payments, refunds and disputes** are their own records. "Paid" is worked out from
  them (rule 8.5). Reports read a kept copy of each trip's figures, worked out again
  after every change to its money (section 5).
- **Owner payouts** are a ledger for each boat on each trip. A mistake is fixed with a
  new row. Nothing that succeeded is ever edited.
- **Busy time** is one calendar per boat, which the database guards (rule 10).
- **History.** Every money action, stage change, note and contact is an event on the
  trip's history. Every email and text is a message row, shown there too (rules 13.1,
  14.4).

**On screen** (PORTALS 2.2, since wave 1), an inquiry is a **lead**. Customers, logins
and brokers are **people**, each with role chips (Guest, Owner, Captain, Crew, Broker,
Admin, Super admin). The tables keep their names.

**Trip stages** (rule 6)

| Stage | How a trip gets there | Holds the date? |
|---|---|---|
| **Requested** | A guest's request to book, or a trip staff saved without sending | No |
| **Quoted** | Staff sent the quote | Yes: the quote hold (48 hours, staff can extend), the guest's open checkout, or a bank payment clearing |
| **Reserved** | The deposit or the full price is paid, or an admin set "pay later" with a reason | Yes |
| **Confirmed** | Every boat has the owner's OK and a captain | Yes |
| **Completed** | On its own, once every boat has ended. Never before (6.5). | Its turnaround, until that passes |
| **Lost** | Closed with nothing received, or the date passed unpaid | No |
| **Cancelled** | Closed after money was received | No |

Changing a confirmed trip's boat or time sends it back to Reserved until it's
reconfirmed (6.4). A Lost trip can be reopened.

---

## 3. Sales: leads, guests and trips

**Leads** (inquiries in the data) are Trips' New lane since wave 2 (PORTALS 13.4).
Each opens on its lead face, `/admin/trips/leads/<id>` (brokers:
`/brokers/trips/leads/<id>`).
- **Where they come from**
  - the home page's form, the experience pages' forms and a boat's question form (no
    account needed). An experience page's lead carries the experience as its occasion
    ("Sandbar day", "Sunset cruise", "Term charter", or the event picked on the special
    events page), which shows on the lead, in the Leads table and in the team alert
  - marketplace emails from Boatsetter and GetMyBoat, read by a parser with an AI
    fallback
  - staff, with + → New trip or lead and no boat picked, for phone calls, Instagram,
    WhatsApp and the like
- The team gets an alert, never whoever added the lead; one a broker added names them.
  The guest gets "we got your question" when they gave an email, except for marketplace
  leads and ones staff logged as already answered.
- **Who it's assigned to** (rule 5.2, since 2026-11-05): a broker's client's lead goes to
  that broker, from a form (when the guest's email or login matched, not a phone alone),
  from the broker, or logged by the team. A marketplace lead goes to the admin who last
  worked the guest, if any. Any other lead the team logs is theirs, or the admin they
  pick; a form's stays Unassigned.
- **The lead face:** what they asked, Free boats for their date and group, the
  timeline with the reply box, and the budget. One gold button: Reply until someone has
  answered, then Build the trip. ⋯ has Close and Reopen.
- **Reply** sends an email, or a text when the guest agreed to texts, from the app. It's
  on the timeline, and off production it goes to the test inbox. Staff can log a call or
  a note instead. Replies are outbound only: the guest's answer arrives in the team's
  inbox.
- The first answer makes it Replied, records when it was answered and stops the
  reply-due alert. An admin's first answer on an unassigned lead claims it.
- Staff can also assign it, close it with a reason, reopen it, or convert it to a trip.
  Converting marks it Converted, so conversion can be reported. A converted lead's page
  opens its trip.
- **The 24-hour promise** (5.3). From 20 hours on, the assigned staff member is alerted
  about a lead nobody has answered. The same goes for a guest's request to book that's
  still Requested. Both are Needs you rows too (section 11).

**Guests** are people with the Guest chip, in the Directory (section 11).
- Each has a page with their trips, leads and history.
- Staff edit the name, email, phone, company, handle and notes in place.

**Trips** (`/admin/trips`; brokers see theirs at `/brokers`): one list over leads and
trips (PORTALS 9.2).
- **Lanes:** Open (the default), New, Quoted, Booked, Done and Closed.
  - Open is New, Quoted and Booked together, by the next deadline.
  - New is new and replied leads, and Requested trips. Booked is Reserved and
    Confirmed. Closed is closed leads, and Lost and Cancelled trips.
  - A search looks across every lane.
- **Columns:** Trip, Guest, Boat and when, Next, Total, Paid, KOS keeps (admins, and it
  can be hidden) and Assigned (admins, with Claim and Assign). A broker in Assigned has a
  small "Broker" tag. A plain admin can't move a broker's row ("Only a super admin can
  move a broker's trip."); a super admin's menu also offers the guest's broker.
- **Next** says who has the ball. It's a gold button when it's us ("Send the quote",
  "Answer for Harbor Line", "Send Ben the balance link"), a countdown when it's someone
  else ("Owner · 18h left", "Guest · pay by 9 PM"), or "Ready". Money and calendar
  trouble come first. The trip page's gold button uses the same rule.
- **Whose clock.** A trip's time is on its boat's clock and names the zone when that isn't
  the team's, Miami's ("Sat, Nov 7 · 10 AM–2 PM CST"). A deadline staff act on is on the
  team's: "pay by 2 PM EST" for a boat in Greece. The same goes for the trip page, the
  Dashboard, the bell and the team's emails.
- **Filters:** Waiting on (Us, Owner or Guest); Mine, Unassigned or Everyone (admins);
  and region, source, boat, owner (admins), assigned (the admins, then brokers with
  work, as "Name · Broker"), and upcoming or past.
- **A broker** sees only the leads and trips assigned to them: their clients', since each
  became theirs (2026-11-05). No pool, no scope pills, no Assigned column and no Claim.
  Never owner pay, KOS keeps or owners' names. A Next that's the team's (the owner's
  answer, a captain, changing a booked trip) reads "KOS team · {verb}".
- An Instant Book trip whose checkout isn't finished appears in no list.
- Old `/admin/bookings` links redirect to the trip or the lead.

**The composer** (`/admin/trips/new`, the + menu's New trip or lead)
- It creates a trip, saves a lead, or converts a lead: when and who, Free boats for that
  slot (one or several boats), prices from each boat's rates or typed by hand, add-ons,
  and a discount and a code (the team's; a broker's composer has neither). A code is
  checked as it's typed, for this guest and whoever the trip goes to; one that doesn't
  work stops the save.
- With no boat picked, its gold button is Save lead. With one, it's Send the quote, and
  Save draft saves it as Requested.
- Admins see where the money goes, and an amber "KOS keeps is under 8%" when KOS keeps is
  under 8% of the guest's total. When the trip goes to a broker it adds "Broker
  commission · {broker} · {rate}" (or "no rate set").
- **Assigned to** (admins) names who it goes to with nobody picked: "{broker} (their
  broker)" for a broker's client, the lead's assignee when building from a lead they may
  still have, else "Me". The team's guest box shows "Client of {broker}". When it goes to
  a broker, a plain admin can't change it. A broker's composer has none.
- **Boat checks** (rules 3.5 to 3.7), run by the server on every create, change, quote
  and Instant Book:
  - Always refused: a time in the past, an inactive boat, a boat with no region or in
    another region, more guests than the boat takes, expired insurance.
  - Refused for guests, a warning for staff: under the minimum hours, outside operating
    hours, inside the advance notice, and a clash with an imported calendar. Staff can
    go ahead after the warning. A day is 24 hours, or the same clock time the next day on
    the night the clocks change.

**The trip page** (`/admin/trips/<id>`; brokers at `/brokers/trips/<id>`)
- **The header:** the trip number above the guest's name, "Created X ago" under it, one
  gold button with the next step (the Trips list's Next), and ⋯.
- **The layout:** from 1280px, Trip details and the timeline on the left and the money
  card on the right, staying in place as you scroll. Narrower, one column with the money
  card first. On a phone the card starts folded to its last line.
- **Each boat:** its time, guests and pickup, the captain, the crew and the captain's
  cost. **The owner line:** the owner (linked to their page), their phone for admins, and
  their OK ("Said yes · Oct 18, 4:10 PM", or the time left and Answer for {owner}).
  Since wave 4 it also offers Ask again, and after a no, Offer another boat and (admins,
  "Not at this price") Change pay and ask again. Ask again and Answer for {owner} are the
  team's: a broker reads "The KOS team confirms with the owner." (2026-11-03).
- **The money card** (section 5): Guest pays, each payment, what's left, and for admins
  where the money goes.
- **The timeline:** events and messages together, on the team's clock, with the reply box
  on top (Email, Text, Log a call, Note). A checkout the guest left unpaid is on it
  ("Checkout closed without a payment: $1,150.00").
- **Edit trip** turns Trip details into the form, with the price lines editor under it.
- **Actions:** price, send the quote, extend the hold, pay later, record a payment,
  refund, correct a payment, Send the balance link, confirm a boat, assign a captain,
  add, swap or drop a boat, reschedule, mark lost, Cancel and refund, reopen, no-show,
  assign (to or from a broker only by a super admin), notes and contact logs.
- **The captain picker** lists the free captains first. A captain on another trip at the
  same time is greyed out with that trip ("On KOS-1047"), and so is one whose license
  runs out first. Assigning one sends them the trip sheet (section 8).

---

## 4. Guests

- **Booking needs an account** (rule 2.2). Guests sign in with an emailed code, a texted
  code, Google, or a password. An email that isn't verified yet is verified by code
  before booking or paying, typed while signed in; there's no "confirm my email" link.
  - **One way in, everywhere** (2026-12-30). The sign-in page and the booking page's
    pop-up show the same steps (`SignInWays`): a code by email first, then a code by
    text, Google and a password. A code by email makes the account for a new email. A
    new number gives a name and an email after its code; that email is confirmed by its
    own code before booking. There is no separate sign-up page: `/sign-up` opens
    `/sign-in`.
  - **Every guest account has a name and a phone number** (Luke, 2026-12-30; rule 2.2,
    `missingDetails`). Right after any sign-in, a guest whose account lacks either is
    sent to **Complete your account** (`/complete-account`) and gives just what's
    missing, once, before going on to the page they asked for. An account made earlier
    without a phone is asked at its next sign-in. The phone is the one they typed, not
    proven by a text unless they signed in by text. People who work with KOS (staff,
    brokers, owners, captains, crew) are set up by the team and aren't asked.
  - **A guest the team already knows isn't asked again.** When a login is linked to its
    guest record (by a proven email), a login with no name or phone takes the ones the
    team typed on the record (`loginDetailsFromCustomer`). It fills blanks only, and the
    guest's timeline says so.
  - Since 2026-12-23 one line sits by the button wherever someone gives KOS their email.
    Signing in or up (the sign-in steps, an owner's invite and the booking
    page's pop-up): "By continuing you agree to our Terms and Privacy Policy, and to
    offers and news by email. Unsubscribe anytime." The home page's form, the experience
    pages' forms and a boat page's question form: "You'll also get offers and news by
    email. Unsubscribe anytime." There's no box to tick (rule 14.2). Texts keep their
    own box (14.1).
  - Signing in takes a guest back to the page they were on (a booking, a trip email's
    link), else to their profile (section 10).
- **The boat page** shows the "from" price before the service fee: the cheapest rate plus
  cleaning, with "Plus service fee" under it (4.1, changed 2026-12-30; boat cards, map
  pins and the search filters use the same price). Each length shows its price the same
  way, and once a time is picked the lines list the service fee and the total. The
  highlights and the price lines say "Captain and crew selection included" (4.2a). Busy
  times show with no names. A start time names its zone
  ("10:00 AM EST"), as every time a guest reads does. Boarding details and parking are
  never on it, nor in what the public API gives.
  - Changing the length (4, 6, 8 hours) keeps what's on the form: the day, the guests and
    the start time (Luke, 2026-12-29; it used to clear the start). Where the new length
    can't start then (it would run into a booking, or past the boat's hours), the card
    says "2:00 PM isn't open for 8 hours. Pick another start time." and the button waits;
    going back to the first length brings the start back.
- **The booking page signs a visitor in without leaving it** (rule 2.2; rebuilt
  2026-12-30). Pressing the button opens a pop-up (`AccountDialog`) with the site's one
  set of sign-in steps. Once signed in, an account that lacks a name or a phone number
  gives them there (**Your details**, the same form as Complete your account), and one
  whose email isn't confirmed types its code. Then the booking carries on. Someone
  already signed in is asked only for what their account lacks. The details are saved
  on the account (`finishMyDetails`; an account with a number keeps it), and the guest's
  customer record takes the name and, when it has none, the phone
  (`phoneCustomerFromAccount`), which is where the team, the crew and the trip's texts
  read it. Both Request to book and Instant Book ask.
- **Instant Book** (on boats that allow it) just means "pay now". The guest picks a time
  and pays the full price: there is no deposit (rule 8.2). The time is held for 35
  minutes while they're in checkout. Paying makes the trip Reserved; the owner is then
  asked, and it's Confirmed only once the owner's OK is in (since 2026-11-10, section 6).
  A checkout they don't finish leaves nothing behind.
- **A code on the booking page** (2026-12-23, rules 4.4 to 4.9): "Add promo code"
  sits under the total. The code from a link, or an offer shown on the website, fills itself
  in. A code that doesn't work says why and leaves the price as it was; one typed without
  Apply is checked when they press the button. The booking sends the total on screen: if
  ours differs, or the code stopped working, nothing is booked, the page shows the new
  price and they press again. A request with no price yet keeps its code, and the trip's
  page says so.
- **A code is for one booking** (rule 4.9). Pay on a trip asks again whether the guest has
  used its code on another trip: if so it comes off, nothing is charged, and they see why
  and the new price. Opening a checkout with a code closes their other one with it.
- **The link and the slim line.** `/offer/HOLIDAY` remembers the code on that browser for
  30 days and opens the boat search. One line ("HOLIDAY: 10% off your charter. Book by
  Jan 4.") shows on the boat search, a boat page, sign-up and the booking page while the
  visitor has a code that works, or an offer is shown on the website. A code that's over
  says so once on the first three, then isn't said again; the booking page only reads the
  code, so it can say it again. Ten wrong codes in ten minutes and that address has to
  wait.
- **Request to book** (every other boat). It makes a Requested trip, and the owner is
  asked at once, even before their pay is set; their yes sends the quote (section 6).
  Staff can send the quote sooner, or decline. A KOS fleet boat's owner isn't asked by
  link: staff call them.
- **Paying before the owner answers** (since 2026-11-10, Luke's B36): any quoted trip
  can be paid. The receipt says we're confirming the date with the boat, and a
  Reserved trip reads "Your date is reserved: we're confirming it with the boat". Only a
  boat whose owner said no can't be paid for ("The boat can't make this date. We're
  finding you options.") until staff offer another boat.
- **My trips** (`/profile/trips`). Each trip shows its boats and times, the price lines,
  the payments, what's left and when it's due, and that gratuity isn't included (4.3).
  Once it's Reserved, Confirmed or Completed it also shows each boat's boarding details
  and parking, which can hold a gate code.
  - **Pay** offers the deposit or the full price before the due date, the full price from
    then on, and the balance once the trip is booked.
  - Coming back from Stripe shows the payment as received. Bank debit is off since
    2026-12-26; if one is ever taken, it shows as clearing, the trip says "Your bank
    payment is clearing" and doesn't ask for that money again.
- **Messages** (since 2026-11-07). `/profile/messages` lists their trips with messages
  beside the open conversation: the guest writes to the KOS Yachts team there and reads
  the trip's updates (the quote, payments, the booking confirmed, a new time, boat or
  captain, a cancel). A trip's page shows its newest message and how many are new, with
  Open messages. The avatar, its menu and the profile rail show their unread count. When something waits 10 minutes unread, they get "You have a new message about
  your trip", at most once an hour per trip; its link signs them in by code first, so a
  guest with no login yet can read it (section 8).
- **Old links still work.** Quote and draft links, the old payment success page and
  `/profile/bookings` all lead to the trip, after sign-in.
- **News and offers**, in the profile's notification settings, is on until the guest turns
  it off (since 2026-12-23). Off unsubscribes them, and on again lifts it. For someone who
  works with KOS it's off until they turn it on, a broker's own client doesn't see it, and
  someone whose email isn't confirmed is asked to confirm it first.
- **The news page** (`/news`, "Stay in the loop") takes an email and puts it on the
  mailing list (since 2026-12-23). It answers "Thanks. You're on the list." whatever the
  address, and under it "Unsubscribed before? Sign in and turn on News and offers in your
  profile.", so it never tells anyone who KOS knows. A guest KOS already has keeps
  everything as it was, an unsubscribe too: anyone can type an address, so joining here
  never lifts one. A bot, or a booking site's address, saves nothing.
- **The terms a guest agrees to** are kept on the trip with their version
  (`TERMS_VERSION`, the date `/terms-of-service` shows). It's `2026-12-30`, the day the
  latest words went live; it became `2026-12-23` when the terms
  and the privacy page say that giving KOS an email also means offers and news by email.
  A trip keeps the version it was agreed under. The date has to be the day this goes live
  (BACKLOG section 7).

---

## 5. Money

**The price** (rule 4)
- **One service fee line on every trip:** 3.99% of the charter, cleaning, add-ons and
  other lines, after the discount. There's no $0.99 and no Zelle waiver. Marketplace
  trips have no fee. It's called a "Service fee" everywhere (4.2).
- **Discounts.** An admin's or super admin's only (`trip:discount`). Brokers (2026-11-03)
  and Operations (2026-12-21) price at the rate card or above: a charter, cleaning or
  catalog add-on under its listed price is refused. Since 2026-12-22 the refusals say
  "only an admin" ("Only an admin can give a discount.", "… only an admin can price it
  lower."), not "the KOS team".
- **Codes** (2026-12-23, rules 4.4 to 4.10). A code is its own line, off the charter only,
  apart from a discount given by hand. Anyone who may price a trip may put an existing one
  on it while it's Requested or Quoted and nothing is paid (a broker can't put one on, change
  it or take it off); never on a broker's client or
  trip, or one from a booking site. Every reprice, swap, added or dropped boat works it out
  again, even after the offer ends. Staff see a warning, not a refusal, when the charter is
  under the code's smallest one, when a source codes aren't for is picked, when the guest
  already used the code on another trip (it names the trip), and when
  reopening a lost trip takes the code past its limit.
- **Rates.** Each boat has rates by hours, days or weeks. Each rate has the owner's net
  and the guest price. The guest price follows the net plus the boat's margin, rounded up
  to $5, unless staff set it by hand (3.2, 3.4). KOS's own boats have no net.
- **No tax lines**, until the accountant says otherwise.
- A migrated trip keeps its old fee rate. Its fee is recomputed the first time its price
  is edited, so the old $0.99 goes then, and the change is logged.

**The schedule** (rule 8.1)
- The deposit is 50%. The balance is due 7 days before the first boat, in the region's
  time zone. A trip booked inside that window pays in full.
- Admins, super admins and Operations can change one trip's deposit or due date (the
  trip's money card, "Change the deposit or due date"). Since 2026-12-22 Operations
  can't set the deposit below the usual one (the Settings deposit) or the balance due
  after the trip's first day; the server refuses with "Only an admin can set a deposit
  that low." or "The balance can't be due after the trip starts. An admin can put a
  trip on pay later." They may raise the deposit and put a raise back. An admin's
  earlier choice (a low deposit, or a date after the trip) stays, and Operations may
  keep it or move the date earlier. Moving the trip earlier or adding an earlier boat
  can't leave the due date, whoever set it, after the new first day either, unless it
  was already after the old first day. That holds Operations ("The balance would be
  due after the trip starts. Move the due date earlier first, or ask an admin.") and a
  broker changing their own trip before it's booked ("The balance would be due after
  the trip starts. Ask the KOS team to change the due date first.");
  `features/trips/use-cases/due-date-guard.ts`.
- **Reminders** go 3 days before the due date and on the day, after 9:00 local. The team
  is told the day after if it's still unpaid.
- The deposit, the days before the due date and the reminder days are settings
  (`/admin/settings`), with the fee, the quote hold, the "not confirmed" alert, the
  owner's answer window and the price rounding.
- Migrated trips keep the old 24-hour terms, so no reminder fires early for them.

**Paying**
- **Through Stripe Checkout:** card, Apple Pay and Google Pay, wherever
  `STRIPE_PAYMENT_METHOD_CONFIGURATION` is set: Production and the dev site have it
  since 2026-12-18 (16.3 step 12). Affirm and Klarna were off in it from the start. US
  bank debit was on until 2026-12-26 and is off in both now (KOS-1054, BACKLOG section
  3). A run without it offers the Stripe account's defaults. A trip has one open
  checkout at a time.
- **Recorded by staff:** Zelle, cash, check, wire, a marketplace payout, or other, with a
  reference and the date it arrived. That's a day on the team's calendar, never one still
  to come, as for refunds, owner pay and commissions marked by hand. A double click records
  it once. The team records them; brokers don't (2026-11-03).
- **One path records every Stripe payment**, whether it arrives by webhook, on the
  guest's return, or through the sweeper. It records once and announces once.
- **A payment can confirm the trip.** When it reserves a trip whose boats all have the
  owner's OK and a captain, the trip is Confirmed too, and the receipt says so. Not when
  a captain is on another trip at the same time: the trip stays Reserved and the team is
  told (12.2). That holds whichever comes last, the payment or the owner's OK, and the
  trip's next step is Change the captain. Once one of
  the two trips has another captain, moved or was cancelled, it's Confirmed by itself,
  within 15 minutes.
- **Real money is never refused.** A payment on a closed trip, or on dates someone else
  took, is recorded and the team is alerted.
- **Bank debits** are off since 2026-12-26 (rule 8.3). What follows is the safety net: for
  the one still clearing (KOS-1054, BACKLOG section 3) and in case the method is switched
  back on. One holds the date while it clears. A balance one covers isn't overdue, and
  nobody is reminded or chased for it. The trip page's money card shows the payment as
  its own greyed line and reads "Balance clearing · A bank payment covers it · nothing to
  collect" in place of "Balance due"; Record a payment warns and asks before it takes more
  money on that trip; and a receipt sent meanwhile says the bank payment is clearing in
  place of a due date. (All of it on `dev`; the live site gets it with the waiting
  update.) If one fails, the money is owed again and the guest is asked to pay again from
  the trip page, unless the money came another way meanwhile (below).
- **Closed after KOS-1054** (2026-12-29, live since 2026-12-30):
  - Every guest email that states the balance reads the same way while a bank payment
    clears: the receipt, the confirmation, the trip details, a refund and a price
    change say it's clearing in place of asking for it, and a price change has no Pay
    button. When it covers only part, those emails and the balance reminders say what
    is clearing and what is to pay after it clears, with no Pay button, and the team
    can't send a pay link until it lands (the guest can pay nothing online meanwhile):
    no screen offers one, and with nothing more urgent to do the Trips list reads
    "Guest · payment clearing", on a Completed trip too (2026-12-30).
  - A bank payment that fails after the money came another way doesn't ask the guest
    to pay again, and the team's alert says so. If only part of it came another way,
    the guest is asked for what's left, not for the failed amount again.
  - Record a payment asks before it records an amount above what's left to pay, judged
    when it's saved, so a stale form or a colleague's entry a moment earlier is caught
    when that leaves less than the amount being recorded (the deposit recorded twice
    isn't: BACKLOG section 3).
  - An online payment that takes a trip past its total: the team's alert says to
    refund the extra. The money card says how much goes back if a clearing payment lands.
  - The Dashboard's chip says Payment clearing, To collect's total leaves clearing
    balances out, and search by amount says Balance clearing (or Payment clearing for
    a bank payment of that amount that hasn't landed, 2026-12-30).
  - Every new pay page is checked: if Stripe offers a method that takes days to clear
    (the setting lives in Stripe, not in the code), the team is told once a day.
  - Still open, in BACKLOG section 3 (five items), chiefly: the wait of up to an hour
    before a missed Stripe notice is caught, and money taken outside the site, which
    only staff can record.
- **Receipts** say what was paid today, what's been paid in total, what's left and when
  it's due (8.6). A guest with no account also gets an invite to see the trip.
- **Mistakes.** A payment entered by mistake is corrected by an admin with a correction
  record. The payment itself is never edited.

**The money card** (PORTALS 8.1–8.5, since wave 2), on the trip page
- **Guest pays:** the price lines, the service fee and the total; each payment (Deposit,
  Balance or Payment) with ⋯ Refund, Correct and, for a card, Stripe; refunds and lost
  chargebacks; and the last line: Balance due, Left to pay, Refund due, or Kept. Money
  that moved is dated on the team's calendar, as Financials counts it.
- **Where it goes** (admins only): what the guest pays; what each owner gets and when it
  moves; captain and costs; tax; **KOS keeps**; the broker's commission; Stripe's fees;
  and **KOS net**.
  - A KOS fleet boat reads "Owner gets · KOS fleet", $0.00, "Kept by KOS".
  - An amber "KOS keeps is under 8%" shows when KOS keeps is under 8% of the guest's
    total.
- **The commission** (since wave 5, rule 2.6) is for the broker the trip is assigned to:
  the guest's broker when the trip was made (since 2026-11-05). Moving or unlinking the
  client later doesn't move the trip or its commission; a super admin reassigning the
  trip does. The team, admins included, never earns.
  - Their rate is a share of the trip price, what the guest pays before tax (Luke's B42,
    since Batch 9, 0099), frozen on the trip when it's booked with its basis. Until the
    trip is over, the card shows an estimate ("10% of the trip price"). Rows written
    before 0099 keep their basis, a share of KOS keeps, and say "of what KOS keeps".
  - It locks when the trip is Completed, payable the day after the trip, from the start of
    that day in Miami wherever the trip was. Then the card reads "owed, payable Sun Nov 8",
    or "paid".
  - **A cancelled trip** (the default, for Luke to confirm): the frozen rate on what was
    kept after refunds (less tax), locked at the cancel and payable the day after. A Lost
    trip pays none.
  - When a super admin moves the trip away from the broker, their unpaid commission is
    cancelled; moved back, it returns at the rate frozen on it. A broker with no rate
    reads "No rate set". A trip that isn't a broker's has no commission line.
  - Super admins pay it in Money > Commissions (section 11).
- **A broker** sees Guest pays and their own commission, not where the rest goes.
- **Send to the guest,** at the bottom: the quote, or the balance link, by email and,
  with consent, text.
- **Send the balance link** sends the guest's trip link to pay what's left, now. It's
  also the gold button on Trips for an overdue balance. Not while a bank payment is
  clearing (above).

**Refunds** (rule 9.1, super admins only since 2026-11-02; an admin's Cancel and refund sends nothing back)
- Issued from the trip page: through Stripe, or recorded for Zelle and the like, where
  staff send the money back themselves.
- **Does it lower the price?** Each refund has a closed Why, and that decides its refund
  credit line on the trip. Money paid twice or taken by mistake lowers nothing. A
  cancellation, goodwill or a price change lowers the price by the refund, less anything
  overpaid before it.
- **Cancel and refund** is one dialog: why the trip is cancelled (guest, weather, boat,
  KOS or other) and one refund amount, split across the payments, card first, then the
  newest. Admins set each owner's pay in the same dialog, filled in from their share of
  what was kept.
  - A Zelle, cash or check part staff haven't ticked as sent is saved as a pending
    refund (since wave 5). It lowers the price, but Kept and the owner-pay suggestion
    leave it out. It waits in Money > To pay, where Mark sent settles it and, unless
    unticked, emails the guest.
- A refund made in the Stripe Dashboard arrives by webhook and waits for staff to decide
  the credit ("needs review").
- A refund never changes the stage, not even a full one (9.2).

**Disputes** (rule 9.8)
- Synced from Stripe, with the evidence deadline's day and hour on the team's clock. The
  team is alerted.
- An open dispute holds the owner's waiting pay. A lost one is absorbed by KOS (Luke
  #14). Nothing is clawed back on its own.

**The daily catch-up with Stripe** fills in Stripe's fee on each payment, re-reads bank
debits still clearing after 7 days, retries refunds Stripe never got, refreshes open
disputes, and settles stuck owner transfers.

**The figures the reports read** (since 2026-11-18). Each trip's money as the rules work
it out (total, paid, balance, KOS keeps, KOS net, when it sails and the rest) is kept in
one row per trip, `trip_figures`, so reports add trips up in the database. The rules
stay in one place in the code; the row is a copy.
- Every change to a trip's money marks the trip, in the same step, and right after it
  the trip's row is worked out again. If that's missed (the server stopped, the trip was
  busy), the trip stays marked: pages that add trips up say "N trips are being
  recalculated" and leave them as they were, and To collect leaves them out until then.
- On the live site a 15-minute job works out every marked trip and a daily job checks
  every trip, failing (in Automations and Needs you) when one was wrong without being
  marked. On the trial, someone runs `npm run db:figures` (`docs/TRIAL-GUIDE.md`
  section 8).
- Nothing that takes, sends, releases or reminds about money reads the copy. Those read
  the trip's payments and lines, as before.

---

## 6. Owners and payouts

**Owner pay**
- It's an amount on each boat of a trip, set from the rate's net when the trip is
  priced (11.1). Admins can change it. Brokers never see it.
- A boat of another owner needs owner pay (or a net rate) before it can be quoted or
  booked by Instant Book. Its owner is asked about a request before that (the ask leaves
  out the pay until it's set).

**How owners are paid** (rule 11.2)
- **Direct deposit** (Stripe Connect). The owner's share of each card payment moves to
  their Stripe account when the guest pays, and is held there. It's released to their
  bank on the first daily run (15:00 UTC: 10 or 11 AM in Miami) after a super admin
  presses **Release** on that trip boat, and never before the local day after the trip
  (since 2026-11-10, Luke's B37). Anything the guest paid another way is made up from
  KOS's balance then.
- **Zelle.** A super admin sends it and records it with Mark sent, which is the release.
  A record made by mistake is voided by a new, negative row.
- **Approved details** (since 2026-11-10, Luke's B39). A Zelle or bank is paid only once a
  super admin has approved it as it stands: the owner face's Money shows what waits
  ("Zelle sam.r@example.com (was sam@example.com)") with **Approve**, after a call to the
  owner. The owner's first one waits too. Owners and admins can enter or change details;
  the header reads "· waiting for approval" until a super admin approves.
- Payouts made before the app tracked them are recorded as "paid outside the app" (11.3).

**When pay waits**
- A dispute is open.
- The trip was cancelled, or the boat dropped, and owner pay hasn't been decided again
  since. Needs you and Money > To pay show the decision, with the suggested amount: the
  owner's share of the money KOS kept (9.3).
- Everything was refunded before the trip.
- The trip isn't booked.

Saving owner pay again lifts the hold, even at the same amount. If owner pay drops below
what's held, the extra is pulled back at once.

**Owner records** are the Directory's Owners pill. Each opens on its owner face,
`/admin/directory/owners/[id]` (section 11).
- The face has the owner's boats, who's waiting on their OK, their payouts, their team
  and invites, and their details, with how they're paid. On a phone, the team (with the
  invite) comes first until someone joins (since 2026-11-09).
- **New owner** (Add person, the + menu, the New boat form) asks for the name, type,
  contact email and phone, Zelle (optional) and notes. Since 2026-11-09 Send invite (on)
  shows once an email is typed, and the invite goes out with the save.
- **Its Money** (since wave 5): what waits for approval with Approve (since 2026-11-10),
  the next payout, a row per trip in the same payout words owners see (8.7), Release,
  Mark sent, Use $X or Set for owner pay to decide, and the payout history. KOS fleet's
  reads "Kept by KOS", with this month's fleet figures.
- **Mark sent** is one Zelle dialog, on the face and in Money > To pay; **Release**
  is one confirm in the same places (Today's Needs you had them too, until 2026-11-19). A record made by mistake is voided on the face.
  Approve, Release, Mark sent and Void are a super admin's; the owner's Zelle row is any
  admin's since 2026-11-10 (a change waits for Approve).
- **Open as owner** (since wave 5, not for KOS fleet) shows the owner's portal as its
  Owner sees it, read-only, for 2 hours. A banner says Read-only, with Back to admin, and
  every save is refused.
- **A boat changes owner** (11.8), with "Move boats here" or "Move to…" on the face.
  - "The boat changed hands" is a sale: upcoming open trips move to the new owner.
  - "It was filed under the wrong owner" fixes a mistake: every trip moves.
  - Either way, held pay is pulled back from the previous owner.
  - **The Set owner sheet** (since wave 3) does it from the boat page's Change, in one save:
    - an existing owner or a new one (how they're paid is optional since 2026-11-09)
    - why it moves, and a net for each rate (suggested from its guest price)
    - Send invite, for a new owner, once an email is typed

    A guest price set by hand, or one with no net before, stays as it is.
  - Since 2026-12-21 every move of a boat to another owner (a sale or a correction,
    from the boat page or the owner page) needs `owner:move-boats`. Admins and super
    admins hold it, so nothing changes for them; Operations, Finance and Marketing don't.

**Owner confirmation** (since wave 4, PORTALS section 7; every booking since 2026-11-10,
Luke's B21, B22, B33 and B36)
- **Every booking asks the owner.** The boats' Ask or Pre-approved setting is gone
  (0098), Instant Book included, and nothing is recorded on its own. The trip is
  Confirmed only once each boat's OK is in and a captain is assigned.
- **A KOS fleet boat's owner isn't set up** on KOS, so nobody is asked by link. The owner
  line reads "Owner not set up: call them and record their OK", and once the trip is
  booked Needs you shows "Call {boat}'s owner" with Record their OK.
- **Owners' boats are asked:**
  - a website Request to book, at once, even before their pay is set (no "You'd earn"
    until it is)
  - a staff trip, with the quote: Ask {owner} and send sends the quote now and asks the
    owner with it. Staff who already have the OK (any boat, KOS fleet's too) tick "I
    already have the owner's OK" and the button reads Send the quote.
  - after the guest pays, when they haven't answered (no ask running and no no)
  - a booked trip whose time, length, boat or owner pay changes, and Ask again
- **The ask says whether the guest has paid:** "Not booked yet: the guest hasn't paid."
  or "The guest has paid. KOS Yachts confirms the booking once you say yes."
- **Who:** email to the account's Owner and Manager members (not deactivated ones), and
  the contact email too (since 2026-11-09). A text to the contact phone only if the
  account agreed to texts and hasn't replied STOP. Managers' asks don't show the pay, and
  nor do the contact email's or the text's once someone has joined. Every email names
  the guest with their email and phone and the trip price (since 2026-11-09, A2).
- **The deadline:** the Settings value "Owner's answer window" (default 24 hours) more
  than 7 days out, 8 hours from 2 to 7 days, 2 hours under 48 hours, and never later
  than 3 hours before the start. A reminder goes halfway. Texts wait for 8 AM to 9 PM,
  boat-local, unless it's short notice, when staff are alerted with the owner's phone too.
  Under 3 hours to go, staff get "Call {owner} now" instead. The owner reads the deadline
  on the boat's clock with its zone ("Answer by Fri 2:15 PM EST"), staff on the team's.
- **The date is held** while the owner decides, until 2 hours after the deadline.
- **The link** (`/o/[token]`) needs no login. It works until the trip starts and dies when
  the owner is asked again, or the boat or its owner changes. A bad link says "This link
  doesn't work." with KOS's phone.
- **A yes** on a website request sends the quote to the guest. On a booked trip it's the
  OK that confirms it, with a captain. A late yes takes the date only if it's still free.
- **A no** has a reason, and blocks the dates for Booked elsewhere, Using it myself and
  Maintenance unless the owner unticks it (not on a booked trip, which keeps its dates).
  Staff get an email and a Needs you row, and a website request's guest is told. After
  the guest paid, the trip stays booked: staff offer another boat, or a super admin
  refunds.
- **No answer** by the deadline is a Needs you row with Answer for, Ask again and Offer
  another boat.
- **Staff answer for the owner** from the trip page, yes or no, saying whether it came by
  phone or by text. The note is optional.
- **Owners are told** of a booking they said yes to, a cancel or a dropped boat, a date
  released, and an answer staff recorded for them, by email. A change asks them again.
- **The two trial trips** whose OK was recorded automatically before 2026-11-10 keep it
  as history: their owner line reads "OK recorded automatically".

**The owner portal** (`/owner`, rebuilt in glass in wave 4; in the light owner theme since
2026-10-30)
- Tabs: Overview, My boats and Charters, plus Earnings for the Owner role. Team, the
  owner switcher and Exit are in the account menu.
- **Overview:** Waiting on you (request cards with Yes and Can't do it), Coming up,
  Needs attention (problems only), and the 4-week outlook, from the earliest today among
  their live boats. Since wave 5, Needs attention also flags a live rate with no net
  (Owner role) and a calendar whose last sync failed, and the owner's own asks read
  "Owner asked" on their calendars.
- **Charters:** Requests, Upcoming, Past and Cancelled. Each opens its charter page,
  `/owner/charters/[tripBoatId]`, the same page the link opens. Since wave 5, **Tell
  KOS** there (and on the link) puts the owner's words on the trip's timeline and emails
  the assigned person and `ADMIN_ALERT_EMAIL`. What happened lists, in order, when it was
  booked, each changed time, and the owner's answers. Every time names its zone.
- **The boat page:** Calendar (with Connect a calendar), Rates (Owner role; "Ask me
  before each booking" is gone since 2026-11-10), and Listing, where owners edit photos, specs, features, the description and insurance,
  with the policy's document. Since wave 5 the policy is a private file: View the
  policy signs a 5-minute link for admins and the boat's owner people only.
- **Earnings:** next payout, booked ahead, by month, by boat and the statement, with one
  set of payout words. "This year" adds up every boat on the team's clock. Since wave 5,
  **Download a monthly statement** saves the emailed statement for a month that's over in
  every active region, as an `.html` file to print.
- Owners see each trip's date, time, boat, guest count and occasion, and since
  2026-11-09 (Luke's A2) the guest's name, email and phone and the price KOS charged
  (the trip's total): on the charter page, the request cards and the request emails.
  The charter list and the boat's calendar name the guest. Only on charters the owner
  is part of (asked, answered or booked); a quote they weren't asked about shows the
  first name only, and the calendar never names the guest of a charter that was the
  boat's earlier owner's. The answer link works without signing in, so it shows the
  first name only and points to the portal. Texts carry no guest details.
- Managers see the same guest details and price, and no owner pay, payouts or earnings
  (11.5; the role reads "No payouts or earnings"). They can answer requests.
- Owners block dates, and remove only the blocks their own people made.
- Owners set their net rates. Staff get a notice asking them to check the margin (3.4).
- Each owner gets a monthly statement between the 1st and the 3rd, once last month is over
  in every active region (not KOS fleet), and insurance reminders 30 days ahead.

**List your boat.** An owner lists a boat with its net rates. It stays off the site until
staff set its margin and press Put it live in its boat page's To go live. There's no
review queue (3.4).
- They pick one of the active regions, each with its clock, or Another location, which is
  saved as no region: nothing is picked for them. The marina comes from place suggestions,
  with its point on the map, or is typed in without one.
- The team's notice says where the boat leaves from and its region. For another location it
  adds that a super admin has to add the region before the boat can go live.
- The owner can hide a live listing and show it again, while it has a region and a place it
  leaves from. Each time goes in the boat's history. One the KOS team took off the site stays
  off until the team puts it back, and the owner's page says so (2026-12-25).

---

## 7. Calendar

- **One calendar per boat, guarded by the database.** Trips, holds and blocks can never
  overlap, turnaround included, even if two guests pay at the same moment (10.1, 10.2).
- **Holds end on their own** (10.3). A sweeper runs every 15 minutes.
- **Blocks:** owner use, maintenance, weather, or other. Staff add them on the boat
  page's calendar (click or drag days) or from the Calendar pill, and owners in the portal. Changing a boat's turnaround re-pads its future
  blocks.
- **Imported calendars** (iCal, every hour). Guests can't book over an imported event.
  Staff get a warning. A payment that lands on one is flagged. After each sync, a clash
  with a KOS trip is alerted once (10.4). An event with no time zone is read in the
  calendar's own zone, else the boat's; an all-day one covers the boat's whole local days.
- **The export feed** shows busy times only, labelled "Busy", each ending after the
  turnaround (10.5). Staff can revoke a boat's feed links.
- **The Calendar pill** (`/admin/calendar`, PORTALS 9.5) is boats × days: 14 days from
  today, or a week or a month, filtered by region, size and owner. On a phone it's a
  list by day.
  - Each cell shows the trip, hold, block or imported event. Since wave 5, a Requested
    trip's hold while its owner decides is on the calendars too, reading "Owner asked".
  - A broker has the same grid at `/brokers/calendar`: their own trips and those trips'
    holds as here, and everything else just "Busy" (section 11).
  - A click on a free day starts a trip there. Dragging across a row opens Block dates
    for those days. An imported event that clashes with a trip is flagged.
  - **Find a free boat:** a date, a start, a length and guests. Each free boat's card
    has the all-in price for that length, KOS keeps (admins), and "Asks owner" on an
    owner's boat (KOS fleet's says KOS fleet). The busy boats are listed with why. With none free then, it says when
    some are: "3 boats are free at 2 PM".
  - The composer and the lead face use the same free-boat rule. For a broker, a busy
    boat's reason reads only "Busy" and its hours, blocks included (2026-11-05).
  - A block or an imported event opens the boat page's calendar at that month.
- **Regions.** Every boat is in a region, and its trips show in that region's time. A boat
  with no region is off the site until staff give it one.
  - Super admins add a region in Settings > Regions, rename it, set the months boats go out
    there and its time zone, and turn it on or off; other staff who open Settings read
    them. The time zone is fixed once the region has a boat or a trip. A region with live
    boats stays on.
  - There are seven to start with: Miami, Chicago, Connecticut and Greece (no boats, off
    since 0090), and Hamptons, Bahamas and Dominican Republic (0114, off).
  - Every region picker offers the active regions, plus the one a record already has. The
    Boats filter also offers an off region that still holds boats, and Financials and the
    Dashboard one with trips in the period.
  - Since wave 5, the server refuses a new trip, lead or boat in a region that's off,
    and a boat moving into it or going live. Editing an existing record isn't blocked.
  - **A boat that changes region** takes its open trips along, each with a line on its
    timeline. Nothing is re-timed: the change is refused, saying what to sort out first,
    when a trip's or a block's time would read differently there, or while a trip has
    another boat on it. The insurance keeps its last day. A Lost trip that's reopened goes
    to the region its boat is in; where the clock differs it stays as it was, and staff are
    told to swap the boat or start a new trip.
  - A region that's on and has live boats is on the website by itself (section 12).
  - For a country outside the US, the Bahamas, Puerto Rico, the Dominican Republic and
    Greece, its code goes in `SUPPORTED_LOCATION_COUNTRIES`
    (`shared/lib/constants/map-constants.ts`; Google takes 15 at most), so guests can find
    it by typing.

---

## 8. Messages and alerts

**What's sent**

| To | Messages |
|---|---|
| Guests | We got your question; we got your request; the quote with the trip link; payment received (the receipt); payment clearing; payment failed; trip confirmed; the balance went up; balance reminder; balance due; trip details 48 hours before, with the boarding details, parking and "gratuity isn't included"; thank you, 1 to 3 days after (with a review link when `GUEST_REVIEW_URL` is set); trip cancelled; refund issued; account invite; since 2026-11-07, "You have a new message about your trip" (something in the trip's messages unread for 10 minutes, at most hourly) |
| Sign-in | Sign-in code; the code to confirm an email; one password email, whichever fits (since 2026-11-06): set-up ("You've been added to KOS Yachts", to a login an admin added that hasn't signed in: what they were added as, sign in with a code, a smaller link to choose a password), choose a password (a login with no password), or reset password; change email (a code to the current address when it's confirmed, then one to the new address, both typed in the profile) |
| New accounts, while it's on (built 2026-12-23) | The welcome email, with an offer's code when one is picked (marketing, rule 14.6) |
| Guests, from staff | Reply (staff's own words, by email or text, from a lead or a trip); the balance link, sent now |
| Guests, since wave 4 | We got your request now says when they'll hear from the boat; the boat can't do it (a website request the owner said no to); your trip's time changed (a booked trip) |
| Owners | You've been paid; portal invite; insurance expiring; monthly statement. Since wave 4: can you do this trip, and its reminder (email, and text if they agreed); new booking; trip changed; trip cancelled; what staff recorded for you; date released |
| Captains | You're the captain (the trip sheet and an .ics invite, when assigned, and again on a new time); tomorrow's trip (the day before); since wave 4, the trip is cancelled or you're off it (the boat was dropped, and since wave 5, another captain was picked or you were removed) |
| The team | One alert layout: new inquiries and requests, payments, trips not confirmed 48 hours before, overdue balances, calendar clashes, payout problems, refunds to review, disputes (rule 14.5). Since wave 5: an owner's no nobody handled in 4 working hours (to every admin), and a problem an owner reported with Tell KOS. Since 2026-11-05: a broker's new trip ("New trip from {broker}"), and a broker's new lead with Added by. Since 2026-11-07: "New message about KOS-1005" (a guest's message unread for 10 minutes, at most hourly), to the trip's assignee alone (the broker included), else `ADMIN_ALERT_EMAIL` |
| The super admins (since 2026-12-22) | "Access change: …" after every change to a staff or broker login: an invite, a level or Broker given, changed or taken away, an invite withdrawn, the sign-in email changed, deactivated, reactivated, deleted (BUSINESS-RULES 13.14). To every super admin who can sign in, the one who made it too, read from the logins, never `ADMIN_ALERT_EMAIL`. Deleting a guest record whose login is staff or a broker sends it too. A changed email's old address, when it was confirmed, gets "Your KOS Yachts sign-in email was changed" (headed "KOS Yachts", not "KOS admin", as it may reach a broker). Only super admins who can sign in get the founders' email: a super admin who stops being one because of this change isn't emailed. |
| Brokers | Nothing about commissions. They see them in Earnings. |

**How it behaves**
- Each email or text is a message row with a dedupe key, so no job sends twice. A failed
  send is retried, up to 5 times.
- **What guests, owners and captains get without anyone pressing Send** is listed in
  Settings > Automated emails, with a preview and Send test email (section 11). A test is a
  copy with made-up details: it has no message row.
- **A time in a guest's or an owner's email or text** always names its zone ("Sat, Nov 28 ·
  10:00 AM – 2:00 PM EST", or "Athens time").
- **Texts** go only to customers who agreed (14.1). Every text says "Reply STOP to opt
  out". STOP and START come back through the Twilio webhook, and Twilio's "opted out"
  error counts as STOP too. Since 2026-12-22 every text to a guest or an owner needs the
  text agreement whatever the sender asks for. Since 2026-12-24 offers by text need their
  own yes instead (14.9), and go only from the live site, once Twilio's messaging service is
  set (`TWILIO_MESSAGING_SERVICE_SID`).
- **Texts guests send** (since 2026-12-24) land where the team works: the trip's Messages,
  the lead, or a new lead, with an email to the team and a row in the bell (14.1). Twilio
  also reports whether each text arrived.
- **Marketing email** goes to everyone who gave KOS their email, until they unsubscribe
  (14.2, since 2026-12-23; until then only to customers with a yes on record). It leaves
  out brokers' own clients, deactivated logins, booking sites' addresses, and people who
  work with KOS who haven't switched News and offers on. Every campaign ends with why
  they got it and an Unsubscribe link. Unsubscribing in Resend, a spam complaint and,
  since 2026-12-22, a campaign email that bounced for good turn it off (section 11,
  Marketing).
- **The welcome email** (14.6, since 2026-12-23) is the one marketing email that goes out one
  by one, from `tick` (section 9), to people who made their own account between an hour and 3
  days ago, after it was switched on, and have no trip. It comes from the campaigns' sender,
  looks like a campaign, and replies reach the team. Having had it doesn't stop a guest from
  being deleted.
  - Its Unsubscribe link is KOS's own, `/unsubscribe/[token]`: no sign-in, one button, and it
    never says whose link it is. Mail apps' own Unsubscribe button posts to
    `/api/unsubscribe/[token]`. A link that isn't KOS's gets a page with the other ways to
    stop. The links are signed with the auth secret, so a new secret ends the ones already
    sent: that page is then what they open.
  - Off the live site it goes only to …@resend.dev addresses, as campaigns do.
- **Team alerts** go to the trip's or lead's assigned staff member, plus
  `ADMIN_ALERT_EMAIL`, never to whoever made it. A broker gets only a lead or request to
  answer and a late balance, and their copy links to the broker portal's pages.
- **Access alerts** (since 2026-12-22) are team alerts with no amounts (`team.alert`,
  kind `access_changed`), sent once the change is saved, even when its history line
  fails; a failed email never fails the change. Words in
  `features/messaging/access-change.ts`, sender `alertAccessChange` in
  `features/messaging/access-alerts.ts`, recipients `superAdminEmails` and
  `accessAlertRecipients`. Off production they follow the team rule below, so a super
  admin's address not in `ADMIN_ALERT_EMAIL` gets them in the test inbox.
- **Captain notices** go by email, and by text when the captain has a phone. They
  don't need a guest's text consent. Assigning again sends again,
  and a new time is reminded again. Since wave 4 a captain is told when the trip is
  cancelled or their boat is dropped, and since wave 5 when they're replaced or removed
  in the picker.
- **Owner texts** (since wave 4) need the owner account's own consent
  (`sms_consent_at`), from the answer page's "Text me future requests" or staff's Agreed
  to texts on the owner face. STOP from an owner's phone sets `sms_opted_out_at`. Only
  the ask and its reminder are texted, between 8 AM and 9 PM boat-local unless it's short
  notice.
- **A message that failed for good** (5 tries, or still failing after 48 hours) is a
  System row in Needs you for a week, when it was about a trip, a lead, an owner or a
  guest.
- **Outside production**
  - Guest, owner and captain email goes to `delivered@resend.dev`, unless
    `ALLOW_REAL_EMAIL=1`.
  - So do sign-in emails: the codes and the password emails. In development the
    terminal prints each code and each password link (`[auth] sign-in code for …`,
    `[auth] account setup link for …`), and the text of every email sent there instead.
  - Team email goes to `ADMIN_ALERT_EMAIL`'s addresses as they are. The assigned staff
    member's copy goes to `delivered@resend.dev`. With nobody else and
    `ADMIN_ALERT_EMAIL` unset, nobody is alerted, and the terminal prints
    `[alert] Nobody to alert`: a broker's new trip is one, since it never goes back to
    them. (Production falls back to the company inbox.)
  - Texts go out only with `ALLOW_REAL_SMS=1`, texted sign-in codes included. Without
    it Code by text says text codes are off.

**In-app messages on trips (since 2026-11-07).** Each trip's guest and the KOS team (its
admins, and the broker it's assigned to) write to each other on the trip, and the trip's
key updates post into the same thread for the guest; owners, captains and crew have
none. A guest sees only their own trips', a broker only the trips assigned to them
(another trip is "not found"), and a broker never reads another broker's messages on a
trip moved to them. A message is plain text, up to 4,000 characters, never edited or
deleted. The team reads its time on the team's clock, the guest on the trip's. Unread:
the guest has their own read mark, and the team shares one, so one admin or the broker
reading a thread clears it for everyone on the team; updates count for the guest only. A
line unread for 10 minutes sends that side one email, at most once an hour per trip: the
guest's goes to their email (off production, the test inbox), the team's to the trip's
assignee, else ADMIN_ALERT_EMAIL. No texts yet. Where the database
branch has Neon Realtime, messages and counts arrive live; elsewhere an open thread or
list checks every 8 seconds, and the counts every minute. Updates the team chose not to
tell the guest about ("Tell the guest" unticked) don't post. Deleting a trip deletes its messages; deleting a login
keeps theirs with no writer.

---

## 9. Scheduled jobs

One route, `/api/cron/<job>`, checks `CRON_SECRET`. Every job is safe to run twice. Each
run is recorded in `job_run`, and a run that finds the last one still going skips.

| Job | When | What it does |
|---|---|---|
| `tick` | Every 15 minutes | Ends expired holds. Closes stale checkouts. Completes trips that have ended. Marks unpaid trips Lost once their date passes (paid ones are flagged instead). Confirms a trip its captain's other trip held back, once that's sorted out. Alerts the team to replies due and trips not confirmed soon. Since wave 4, sends owner texts held through quiet hours, owner reminders, and marks owners who didn't answer by the deadline. Since wave 5, escalates an owner's no nobody handled in 4 working hours (9 AM to 6 PM Eastern) to every admin, once. Sends trip details, balance reminders and thank-yous. Since 2026-12-23, while it's switched on, sends the welcome email to new accounts (rule 14.6), up to 50 people a run. Since 2026-11-07, emails a trip's guest or team about a message unread for 10 minutes (at most hourly). Retries failed messages. Since 2026-12-24, sends offers by text, from noon to 8 PM in Miami (rule 14.9). Publishes the news posts scheduled for then. Since 2026-11-18, right after closing trips, works out again the figures of any trip still marked (section 5). |
| `daily` | 13:00 UTC | Insurance reminders. The Stripe catch-up. Monthly owner statements, on days 1 to 3, once last month is over in every active region (each owner gets a month's once). Since wave 2, each captain of a booked boat that starts tomorrow gets a reminder with the trip sheet. Since wave 5, closes a New or Replied lead as No answer after 21 days with no activity, or once its fixed date has passed. Since 2026-11-18, last, checks every trip's figures against its money and fails when one was wrong without being marked; it fixes it and names the trip and the figures. |
| `calendar-sync` | Hourly | Imports owners' calendars, then flags clashes |
| `marketing-sync` | Hourly, at :30 | Since 2026-12-22, first asks Resend about each campaign still Scheduled after its time (up to 50 a run): sent there becomes Sent, at Resend's time; deleted there becomes a draft again, and so does one Resend calls cancelled or a draft, but only an hour or more after its time (until then it may be a schedule Resend hasn't started); queued waits for the next run. Since 2026-12-23 it also asks about campaigns sent in the last 7 days with no results yet: one Resend took and then sent to nobody (its plan holds fewer contacts than KOS has) becomes a draft again after the same hour. The Campaigns list ("Not sent"), the Calendar and its own page say so until it is sent again or deleted; the bell shows the job until its next good run, to admins only. One that failed or was cancelled after its first emails were out counts as sent, never a draft. A failure there never stops the rest. Then brings Resend's lists up to date, up to 1,000 people a run. Since 2026-12-23 everyone who gets marketing email goes on them, new guests included; whoever unsubscribed is unsubscribed there; and someone the rule now leaves out (a new captain, a broker's client) comes off, never marked unsubscribed. People coming off go first. Off the live site only …@resend.dev addresses go. Last, since 2026-12-23, its own step: asks Resend what became of each campaign sent in the last 30 days (delivered, opened, clicked, bounced, spam, unsubscribed) and keeps the counts on the campaign. An answer it can't read changes nothing and shows as a failed step. Then, since 2026-12-24, "Social post status": asks Buffer what became of each post scheduled there, once Buffer is connected. |
| `owner-payouts` | 15:00 UTC | Releases owners' pay a super admin released, to an approved bank, from the local day after each trip (PORTALS 8.6), and makes up any gap |

Vercel runs these only on production deployments. Locally and on `dev`, someone has
to call them.

**Seeing that they ran** (since wave 1)
- Settings > Automations lists each job's last run: when, OK or failed, and what each
  step did. A run skipped because the last one was still going is passed over.
- A job whose last run failed is a System row in Needs you for a week, until a later run
  succeeds. So is a Stripe event that failed and hasn't gone through since.
- Since wave 5, Automations also shows each job's next run. A job that's late for its
  schedule gets a Late chip there and is a System row in Needs you. Both only where the
  crons run (Vercel production): locally and on `dev` no job shows a next run and the
  page's top line ends "Nothing runs on a schedule here: the schedule runs the jobs in
  production only.", so the trial never shows a late job.

**The first runs (2026-10-26, wave 0's proof).** Until then `job_run` and `stripe_event`
were empty: nothing automatic had ever run on the new data.
- **By hand, through the dev server, in Stripe test mode.** All five jobs answered 200
  and wrote a `job_run` row each. A missing or wrong secret got 401, and an unknown job
  404.
  - `tick` found one stale checkout and closed it: trip 1002's balance checkout, whose
    Stripe session had expired on Oct 3. Nothing else was due.
  - `daily`, `calendar-sync`, `marketing-sync` and `owner-payouts` had nothing to do.
- **The Stripe webhook**, with signed test events:
  - A missing, wrong or tampered signature, or one an hour old, got 400 and wrote
    nothing.
  - Each event was recorded once; the same event again changed nothing.
  - Events about unknown sessions, payments or accounts were recorded and ignored.
  - A live-mode event was logged and ignored, as it should be on a test deployment.
  - A refund for a made-up payment failed on purpose: 500 twice, kept with its error
    for a retry. That row is still on `dev`, unprocessed. It's harmless, but Needs
    you shows it as a System row until a week after it arrived.
- **With the clock moved forward**, on a throwaway copy, for trip 1005 (Wed Oct 28, no
  owner OK, no captain):
  - Mon 9:05 AM Eastern, once its 48-hour window opened: the "not confirmed" alert and
    the guest's trip details went out, both to the test inbox. The next tick sent
    nothing new.
  - Wed 5:15 PM, after its 5 PM end: the trip was Completed.
  - Wed 11:30 PM: no payout, since it was still the trip's day.
  - Thu 11 AM: the $3,913 was released as a Stripe test-mode payout, the owner payout
    was marked Paid, and `owner.paid` went to the owner's 2 members (to the test inbox).
- **What went wrong, and why**
  - One bug: the "not confirmed" job counted an alert as sent even when the dedupe had
    held it back, so `job_run` would show "alerted" on every tick for two days. Fixed:
    `alertTeam` now returns what happened for each recipient, and the jobs count that
    (`redirected`, `duplicate`, `noTeamRecipient`). The overdue-balance and reply-due
    alerts count the same way now.
  - The stale-checkout sweep wrote no event on the trip, so the timeline didn't show
    it (PORTALS 10.2 says every automatic step should). It writes one since (section 3).
  - The first unknown-job call got a bare 400. That was the test harness: `.env.local`
    has Windows line endings, so the secret read from it carried a stray character. The
    app was fine.
  - Not tried: a text (none was due, and off production texts are skipped), a live
    Connect payout, and topping up from KOS's balance.
  - `ADMIN_ALERT_EMAIL` isn't set locally, so the alert reached only the assigned staff
    member, redirected to the test inbox.
  - The database tests time out under their 30-second limit from a slow connection
    (about 160 ms a query to Neon). With a longer limit they all pass.
- **Still to see on `dev` itself**: trip 1005's real alert and payout (PORTALS
  13.1).

---

## 10. Staff, permissions and sign-in

**Roles:** super admin, admin, Operations (`ops`), Finance (`finance`), Marketing
(`marketing`), broker, captain, crew and customer. One person can hold several, except
that Operations, Finance and Marketing each stand alone among the staff and broker roles
(since 2026-12-21, BUSINESS-RULES 13.10: one per login, never with admin, super admin or
broker, given and taken only by a super admin). A super admin (Aidan and Luke, since 2026-11-02) is stored with admin
(`"admin,superadmin"`); the first ones come from `database/scripts/set-super-admin.ts`
(on prod with `--prod --confirm-prod=<prod host>`, from `main`; section 16).
Owners aren't a role: they're members of an owner account, as Owner or Manager.

| Action | Broker | Admin | Super admin |
|---|---|---|---|
| Leads, guests, trips and quotes | ✓ (their own clients only: adding one, priced from the rate card, changed until booked, sent) | ✓ (all) | ✓ (all) |
| Claim a lead or trip, or assign it to an admin | | ✓ | ✓ |
| Move a lead or trip to or from a broker; move a client to another broker, or unlink them | | | ✓ |
| Record a Zelle, cash or check payment | | ✓ | ✓ |
| Confirm a boat, assign a captain or crew, mark lost, no-show, reopen | | ✓ | ✓ |
| A discount, or a price under the rate card; making and changing discount codes (since 2026-12-23) | | ✓ | ✓ |
| Pay later, owner pay, cancelling a paid trip, corrections | | ✓ | ✓ |
| Assign to someone else, see costs and margins | | ✓ | ✓ |
| Owner records, making someone a captain or crew or stopping them, reading the settings | | ✓ | ✓ |
| Deleting a guest record or a login with nothing on it (since 2026-11-06) | | ✓ | ✓ (also a broker's client, and staff or broker logins) |
| Refunds; owner payouts: Release, Approve a Zelle or bank, Mark sent (an owner's Zelle is any admin's to enter since 2026-11-10) | | | ✓ |
| Changing the settings; staff and broker logins (access, adding one, changing one) | | | ✓ |
| Adding a broker; a broker's rate and Zelle; deactivating or deleting a broker record with no login (since 2026-11-06) | | | ✓ |
| Commissions (since wave 5) | ✓ (their own, in Earnings) | ✓ (all, in Money) | ✓ (all, and paying them) |

- **Operations, Finance and Marketing** (since 2026-12-21; the full table is
  BUSINESS-RULES 13). Operations run trips, leads, guests, boats, owners' contact
  details, captains and crew from the rate card, are given and claim trips, and see
  what guests pay and have paid, never KOS's money (economics, owner pay, captain cost,
  payouts, commissions, company money); they make captains and crew only on a guest's,
  captain's or crew member's login, never their own or a staff, broker or owner's-team
  login, and alerts about an owner's payouts on a trip given to them go to the team
  alert address instead. Finance see every trip with all its money, Money's tabs, the
  CSV, the company's own figures and the assistant, read the team chat without writing
  there, and record and correct Zelle, cash and check payments; they change nothing else.
  Marketing open Campaigns, Offers (to see, not to make: never money, guests or trips), the Mailing list and the Blog only (the broker portal sends them back there); on the Mailing list they add contacts, export the list and unsubscribe someone, a past guest or lead included; adding changes nothing about someone KOS already has, and unsubscribing changes only marketing email, never texts (2026-12-23). None of them refunds, releases owner pay, changes what
  sets the margin, moves boats between owners, changes who is on an owner's team,
  changes a login's email or roles, deletes a guest or changes settings. No migration:
  the role is a word on the login.
- **Tightened on 2026-12-22** (BUSINESS-RULES 13; no migration):
  - Admins no longer hold Better Auth's `impersonate`, `set-password` or session
    statements (super admins keep its whole set). No screen used them. Admins keep
    `set-role`: it is what lets them make any login a captain or crew, or stop it, as
    before; giving a level or Broker stays a super admin's (`team:manage`).
  - Deleting a catalog add-on needs `boat:delete` (admins and super admins), as deleting
    a boat; Operations switch one off with Active.
  - Finance lost `boat:view`, which opened only the staff boat pickers they never reach.
  - Operations can't set a trip's deposit below the usual one or its balance due after
    the trip starts, by the schedule or by moving the trip; nor can a broker by moving
    their own trip (section 5).
  - Nobody changes their own sign-in email from their Directory page (section 11).
  - Every change to a staff or broker login's access emails the super admins (section
    8), a guest record deleted with such a login too.
  - The access-level cards were reworded (Settings > Workspace members, section 11), and
    the discount, marketplace and rate-card refusals say "only an admin".
  - Staff who lack a permission are no longer told "Only the KOS team can do that." on
    a trip's door or a lead's door (they are the KOS team): they hear "You don't have
    access to that.", as on a login's Delete. Finance writing to a trip's team
    messages, or marking them read, hear "You can read these messages, not write
    here." Brokers still hear "the KOS team".
  - Not yet: changing your own email in Account settings sends no access alert, and
    neither do terminal scripts run with database access
    (`database/scripts/set-super-admin.ts`, and `pre-drop-fix.ts`'s deactivate):
    whoever runs them tells the other founder. The database tests for these changes are
    written but haven't run.
- **No two-factor sign-in** (13.2). Removed on 2026-11-02 (Luke: not required for
  anyone). `REQUIRE_ADMIN_2FA` is never set.
- **Every money action is logged** with who, when, and what changed (13.1).
- **Directory** (`/admin/directory`, People until 2026-12-21; section 11): add, edit in place, make captain or crew or
  stop them, deactivate, delete. Every broker signs in (since 2026-11-06):
  - A super admin adds one with Add person > Broker: name, email, phone (optional) and
    a commission % (required). It makes their login and their outside broker record at
    that rate, and emails them how to sign in. An older broker record with no login and
    that email becomes theirs (the same record, at the new rate, active again). An email
    that's already someone's login is refused, pointing to their page, where a super
    admin can turn on Broker in Access instead.
  - Turning on Broker in Access does the same for someone who already has a login (a
    guest, say), but takes over an older record only once their email is confirmed, so
    nobody who signs up with an old broker's address gets their clients. One login can't
    be an admin and a broker: admins don't earn.
  - Their clients link to their record and their commissions are paid to it. Taking the
    role away keeps the record and its clients, but it takes no new work.
  - A broker's rate and Zelle are on the Broker panel of their page (super admins set
    them; admins read them), with what they're owed, what they were paid this year and
    their clients. Changes are in the broker's history. Money > Commissions > Broker
    rates is a read-only list of those rates, each opening the broker's page.
  - Older broker records with no login (none can be made now) have no clients and earn
    nothing. A super admin deactivates, reactivates or deletes one from its ⋯.
- **Captains** are checked when assigned: active, licensed on the trip date, and not on
  another trip at the same time (12.2). Make a captain asks for notes only; the license
  goes in Captain details, and a trip refuses a captain whose license expiry isn't on
  file. Their captain dashboard, in their profile, lists their charters. Signing in
  takes them there, and the avatar menus link it.
- **Crew** have their own page since 2026-11-06, Crew trips (`/profile/crew`): their
  booked trips (Reserved, Confirmed) from now. Signing in takes them there.
- **Stop being a captain / Stop being crew** (the person page's ⋯, admins, super admins
  and Operations; admins and super admins on any login, Operations not on their own, a
  staff or broker login, or one on an owner's team): the dialog
  lists the upcoming trips they're on. Saving takes them off those trips (a captain is
  told, and each trip then needs a captain), sets their profile inactive (the license
  and notes stay) and removes the role. Make a captain or Make
  crew brings them back.

**Signing in** (since 2026-11-06)

| Who | Lands on |
|---|---|
| Super admin, admin | The admin (`/admin`) |
| Broker | The broker portal (`/brokers`) |
| Owner or Manager of an owner | The owner portal (`/owner`) |
| Captain | The captain dashboard (`/profile/captain`) |
| Crew (since 2026-11-06) | Crew trips (`/profile/crew`) |
| Guest | Their profile (`/profile`) |

- **Several roles:** admin first, then broker, then owner, then captain, then crew. A member of
  only KOS fleet's own account isn't an owner here.
- **A page they were on the way to comes first:** a booking, a trip email's link, an
  admin page opened while signed out, the owner invite, List your boat. The header's
  Sign in lands in their area. The home page stays the home page. Forgot password keeps
  that page too (since 2026-11-09): the emailed link's password form goes on to it.
- **The owner invite** (since 2026-11-09) has its own ways in, on its page: a code to
  the invited email, Google, a code by text, a new password with the invited email, a
  password sign-in. The invited email stays on the server; the page shows it partly
  hidden. Each comes back to the invite and joins at once; someone signed in with
  another email gets "Not you? Sign out".
- **Signed in already,** the sign-in, sign-up and forgot-password pages send them to
  the same place.
- **A door that isn't theirs** (the broker portal, the owner portal, the captain
  dashboard, Crew trips) sends them to their own area. The admin sends them to the 403 page: "You
  don't have access to that page.", with one button to their own area and View the
  website.
- **The menus:** the website's avatar menu and the profile's side menu list Admin,
  Broker portal, Owner portal and Captain dashboard, as the person holds them, in that
  order, and Crew trips for crew who aren't captains (the captain dashboard already
  lists a captain's crew trips). The admin's and broker's avatar menus have Your
  profile, then the other portals, then Captain dashboard for a captain or Crew trips
  for crew.
- **Someone new** gets the set-up email, "You've been added to KOS Yachts", saying what
  as (an admin, a broker, a captain, crew). They sign in with a code to that email; a
  smaller link lets them choose a password instead (it lasts an hour).
  - Settings > Workspace members > Invite member (since 2026-12-21; Settings > Team until
    2026-12-22) and Add person > Broker send it at once.
    If the invite's email fails, the invite stands and says so; Resend invite sends it
    again. An existing login given a team level gets it only if it never signed in.
  - Add person > Captain or Crew sends it when the Make a captain or Make crew form
    that opens next is saved, so it names the role. Closed without saving, the ⋯ menu
    sends it.
  - Someone who already has a login and is given a role gets no email.
- **On their page,** Login details' How they sign in reads "Not signed in yet" until
  they do. Their first sign-in, any way in, is recorded on the login and never undone,
  so a guest who signs in by code doesn't read that way again when their email or phone
  is changed and they sign out. The ⋯ menu sends the email that fits now: Send set-up
  email, Send a link to choose a password, or Send password reset email. A deactivated
  person has none.
- **Forgot password** emails a reset to a login with a password, and "Choose a password
  for your KOS Yachts account" to one without (a code, Google or text). It answers the
  same for every address, and a deactivated login gets nothing.
- **Choosing a password** from any of these emails signs them straight in and takes
  them to their area. The link works even in a browser that's already signed in, and
  signs it in as the link's owner; when that's someone else, the page says so.
  Deactivating someone cancels any link already sent to them.
- **A deactivated person** is told "This account has been deactivated. If you think
  that's a mistake, contact us at contact@kosyachts.com.", by an email code, a text
  code, a password or Google. Their codes are still sent.
- **Bots (2026-12-30):** a sign-in code is emailed only when a real browser on our pages
  asks for it (Vercel's bot check, which the guest never sees). A program asking for
  codes for a list of addresses is refused and nothing is sent. The iPhone app is sent a
  code only for an address that already has an account.
- **Limits:** 3 email codes per address in 10 minutes, and 20 from one network. A code
  to confirm an email counts only when it's sent (asked for signed in as that address).
  Text codes: 3 per number and 10 from one network. Text sign-in has "Send a new code".
- **Trying a code, and the forms anyone can send,** have limits too, counted once for every
  server, by a hash of who or what is trying:
  - a texted code: 8 tries per number in 10 minutes. Finishing a phone sign-up: 5 tries
    per code in 15 minutes, 10 from one network in 10.
  - the website's forms: 5 per form from one network and 3 per email in 10 minutes. The
    news page: 5 from one network.
  - an owner invite: 20 codes sent and 20 tried from one network in 10 minutes, 8 tried per
    invite; 10 sign-ups from one network, 5 per invite.
  - Tell KOS on an owner's answer link: 5 per link and 5 from one network in 10 minutes.

---

## 11. The admin: pages, the Dashboard, the Directory, Money and Settings

Since wave 1 (PORTALS 13.3), with the changes of waves 2 to 5 (13.4 to 13.7).

**Who gets in** (since 2026-12-21, PORTALS 3.5): the admin opens for anyone whose role
holds the admin portal (`portal:admin`): admins, super admins, Operations, Finance and
Marketing. Each page also asks the permission its main door checks; someone in the portal
without it sees "Not part of your role" with a way back to their own first page. The
assistant also needs the money permissions. Who a trip can be given to, and "every admin"
in the team's emails, is the team whose role takes trips (`trip:claim`): admins, super
admins and Operations.

**Each role's own bar** (since 2026-12-21, PORTALS 3.1 and 3.3, BUSINESS-RULES 13.11):
the pills, the gear's sections, Marketing's sections, the + items, search's kinds and
rows, the bell and Messages show only what the viewer's role opens. Admins and super
admins see everything as before. Admins, super admins, Operations and Finance start on
the Dashboard; Marketing start on Marketing > Calendar (signing in and `/admin` send
them there), with the Marketing pill alone: no other pill, no bell, no Messages and no
gear. Buttons that would only be refused
are hidden (Finance's New trip, Operations' Delete boat, New owner's Zelle and contact,
Set owner's correction).

**The top bar** (PORTALS 3.1)
- **Seven labelled pills:** Dashboard (Today until 2026-11-19), Trips, Calendar, Boats, Directory (People until 2026-12-21), Money and Marketing (since 2026-12-22: Calendar, Idea Studio, Campaigns, Offers, Mailing list, Blog). Then search,
  +, the bell, Messages (since 2026-11-07), the gear (Settings) and the account. With
  seven, the pills' icons show from 2xl, and a row that doesn't fit scrolls sideways.
- From `lg` it's one row; the admin's seven pills join it from `xl` (1280px), since
  they don't fit beside the controls below that. Narrower, the pills take a second row,
  a track that scrolls sideways when they don't fit, with Settings its last pill below
  `md`. Marketing's lone pill shows only in the row, from `lg`.
- **Search** (Cmd+K) finds trips by number, guest or amount, leads, people (one hit per
  person), owners, boats, the pages and the + actions. Its last row, "Ask KOS", opens the
  KOS Agent with the question typed in, not sent.
- **+** has New trip or lead (since wave 2, one door), New boat, New owner and New
  person.
- **The bell** is Needs you (below): Now, Today and This week, every row, with Mine or
  Everyone. Its badge counts Now and Today, red when something is in Now.
- **Messages** (since 2026-11-07), the speech-bubble circle beside the bell, with the
  guests' messages the team hasn't read across every trip: `/admin/messages` lists the
  trips someone has written on, newest first, each with its last line and its unread
  count (pills: All, Awaiting reply, Unread), and opens `/admin/messages/[tripId]`, the
  list beside the thread. The trip page's Messages panel sits above Trip details.
  The team can write first on any trip. Section 8 has how it behaves.
- **The broker portal** (`/brokers`, since wave 5) has four pills (Clients since
  2026-11-05), then search, + and the bell, and Messages (since 2026-11-07: the trips
  assigned to them, `/brokers/messages` and its conversation pages, and the trip page's
  Messages panel):
  - **Trips:** the same list as the admin's, with only the leads and trips assigned to
    them: no scope pills, no Assigned column and no Claim (since 2026-11-03).
  - **A lead of theirs** whose guest a super admin has since moved or unlinked can still
    be read and answered, but not built ("This guest isn't your client any more. Ask
    the team."). One that became a trip they can't open reads only, names no trip, and
    says "This lead became a trip the KOS team handles now." (2026-11-05).
  - **Clients** (`/brokers/clients`): their clients by name, with the email and phone
    (each copies on click), how many trips they have with the broker, the next trip or
    else the latest (it opens), and Paid in the Trips list's words. Never commission.
    The gold + opens Add client: a name, and an email and a phone when known. Anyone
    else's email or phone is refused: "Already a KOS guest. Ask the team." Their own
    client's reads "Already your client." Either way the row lights up. Only a broker
    who adds clients (an active outside record) sees the pill; an admin in `/brokers`
    doesn't. A retired broker who opens the page sees their clients, without Add client.
  - **Calendar:** the admin's grid. Their own trips and those trips' holds show the
    guest and open; everything else, other trips and holds, checkouts, blocks and
    imported events, is one quiet "Busy" with its hours and opens nothing. The key reads
    Your trip, Held, Busy. Drag-to-block is off, and there's no owner filter.
  - **Earnings:** Owed to you, Paid this year and Your rate (Paid by Zelle; "None" for
    a team or admin's record, which doesn't earn), then a row per trip: Estimate, Owed
    or Paid, with the day. A row opens its trip while the trip is assigned to them.
  - **Search** finds only their own trips and leads, with no Ask KOS. **+** is a round
    link to New trip or lead. **The bell** lists only the rows they can act on (a lead or
    request to answer, a quote about to lapse, a late balance), with no Mine or
    Everyone.
  - **A trip** changes (details, boats, price at the rate card or above, notes) only
    until it's booked; the quote, the pay link and Email or Text go any time. Record
    payment, Captain and Crew, Discount, Answer for the owner, Ask again, Mark lost,
    No-show, Reopen, Pay later and Cancel aren't shown: they're the team's. Its timeline
    has no team alerts and only their own commission's lines; another broker who had
    it reads "another broker".
  - **New trip or lead** has no Discount, Code, Assigned to (it's theirs) or "I already have
    the owner's OK". The guest box finds only their own clients, and a new guest typed
    in becomes their client. Another guest's email or phone is refused at the guest box:
    "Already a KOS guest. Ask the team." Saving alerts the team.

**Where things are.** Old links redirect, keeping their search and filters.

| Was | Now |
|---|---|
| `/admin`, the desk | `/admin`, **Dashboard** (Today until 2026-11-19) |
| `/admin/inquiries`, `/admin/trips/leads` (wave 1's leads list) | `/admin/trips?lane=new`, keeping the other parameters |
| `/admin/inquiries?log=true`, `/admin/trips/leads?log=true` | `/admin/trips/new` |
| `/admin/inquiries/[id]` | `/admin/trips/leads/[id]`, or the trip once the lead became one |
| `/admin/trips?stage=…` | `/admin/trips?lane=…`, that stage's lane |
| `/admin/trips?view=calendar`, `/admin/bookings?view=calendar` | `/admin/calendar` (an old `?month=` opens that month) |
| `/brokers/inquiries`, `/brokers/inquiries/[id]` | `/brokers?lane=new`, `/brokers/trips/leads/[id]` |
| `/admin/customers` | `/admin/directory?role=guest` |
| `/admin/users` | `/admin/directory`, with the old view as a pill (`?newUser=true` opens Add person; `?view=admin` goes to Settings > Workspace members) |
| `/admin/owners` | `/admin/directory?role=owner` |
| `/admin/customers/[id]`, `/admin/users/[id]` | `/admin/directory/[id]` |
| `/admin/owners/[id]` | `/admin/directory/owners/[id]`, the owner face |
| `/admin/people/**` (People, until 2026-12-21) | `/admin/directory/**`, keeping every parameter |
| `/admin/people?list=email` | `/admin/marketing/mailing-list`, the Mailing list |
| `/admin/people?role=staff`, `/admin/users?view=admin` | `/admin/settings/members`, Settings > Workspace members |
| `/admin/marketing` | the viewer's first Marketing section, the Calendar |
| `/admin/add-ons` | `/admin/settings/add-ons` |
| `/admin/boats/[id]/edit` (since wave 3) | `/admin/boats/[id]`, the boat page |
| `/admin/boats/[id]/calendar` (since wave 3) | `/admin/boats/[id]#calendar`, keeping `?month=` |
| `/admin/boats/create` (since wave 3) | `/admin/boats?new=1`, the New boat sheet, keeping `?owner=` |
| *(new)* | `/admin/money`, `/admin/settings/regions`, `/admin/settings/automations`, `/admin/settings/emails` |

`/admin/assistant` hasn't moved. It's the KOS Agent: since 2026-12-24 a button in the top bar
from md, an item in the account menu below it, and in search.

**Dashboard** (`/admin`, since 2026-11-19, rebuilt 2026-12-21 for the staff roles;
PORTALS 9.1)
- **The period row:** the period's words with ‹ › steps, and Month · Year · All time and
  the regions (when there's more than one to pick, as on Financials), Financials' own
  `PeriodControls`; the URL carries `?period=` and `?region=`. For someone who sees the
  money, a round **Hide money** switch at its end.
- **Upcoming trips** (Luke's Charter Dash), always, from today: four tabs, each with
  how many trips it lists (Next 30 days, Next 7 days, Not ready, Balance overdue; the
  last two amber above zero), then every departure by day, Today first, with a muted
  "Week of Tue, Dec 29" line before each later Tuesday-to-Monday week (no chart: the day
  strip came off 2026-12-27). A boat's tile: its photo, the time out ("10:00 AM–2:00 PM",
  with "CST" when the boat's clock isn't the team's) and the boat; guest, guests, the
  trip ref and the pickup; chips in words (Underway, the owner's OK or KOS fleet, the
  captain, and Paid or what's due or overdue).
- **With money** (admins, super admins and Finance, money not hidden): Performance
  across the top (GMV, Expenses, Revenue, Trips, the chart, with the guests' payments
  split by trips ahead and sailed beside it), then Where bookings come from and Broker
  commissions beside Upcoming. Cash position and Owner payouts came off the Dashboard
  2026-12-27 (Aidan): those figures are on Money > Financials (Right now, Owed to
  owners).
- **Without money** (Operations, or Hide money on): the Trips chart (trips sailing by
  month) and Where bookings come from (counts only) beside Upcoming, and nothing else.
  The money chips say Paid, Payment clearing, Balance due, Balance overdue or Not
  calculated yet. The money blocks aren't mounted,
  so their doors never run and no amount reaches the page.
- **Marketing** is sent to Marketing > Calendar.
- **Hide money** is a cookie on the browser (`kos_hide_money`, only under `/admin`, a
  year), not an account setting and not a permission: it covers the Dashboard only, so a
  trip page opened while sharing still shows amounts. No migration.
- Gone with Today: the hero, Business, Recent money, Next 7 days, and Needs you as a
  block.

**Needs you** (the bell): one row per job; its rows open the record.
- The jobs: a lead or request to reply to, a missing owner OK (Answer for {owner}),
  since wave 4 an owner's no or no answer, a late yes on a taken date, and short
  notice (Offer another boat, Answer for, or "Call {owner} now"), no captain within 7
  days, an overdue balance (Send {guest} the pay link; the row opens the trip while a
  bank payment is clearing), a quote whose hold ends soon
  (Nudge), Zelle owner pay due (Mark sent), and what failed (messages, Stripe events,
  job runs).
- Every flag of the old Needs attention list is a row too: paid but not reserved, a
  refund due or to review, an open dispute, a payment on a closed trip, owner pay
  missing or to decide, a calendar clash, a payout problem and insurance expiring.
- Grouped Now, Today and This week, with Mine or Everyone.
- A quote's end is on the team's clock. Insurance reads "ends today" through the boat's last
  covered day, and expired only after it.
- A broker sees only the rows assigned to them, and nothing about owner pay or the
  system.
- **KOS fleet's boats** need their OK only on booked trips within 48 hours, so they
  don't fill the list. They don't count in Waiting on owners (Trips, Waiting on: Owner).

**Directory** (`/admin/directory`; People at `/admin/people` until 2026-12-21, which
redirects)
- Everyone KOS deals with, in one list:
  - a guest with their login
  - a login with no guest record (staff, captains)
  - an older broker record with no login (under Everyone only, "No login")
  - each owner record, with KOS fleet first ("Kept by KOS")
- **Pills:** Everyone, Guests, Owners, Crew and Brokers (on 2026-12-21 the Staff pill went
  to Settings > Team, Settings > Workspace members since 2026-12-22, and the Mailing list
  to its own page, Marketing > Mailing list since 2026-12-22; the old links go
  there). **Filters:** Marketing email OK (Email list OK until 2026-12-21; since 2026-12-23
  whoever gets offers and news by email), Texts OK, Has a login, Deactivated (Crew and
  Brokers have Deactivated only). Brokers lists outside brokers who sign in, with their
  phone, rate, owed and paid this year (since 2026-11-06; no Team or Outside).
- **People only on the mailing list** (since 2026-12-23): someone KOS has just as an
  address from a list, the news page or Add contacts, with no login, trip or lead, is on no
  pill and in no count here. An empty search says so. Search and the guest pickers still
  find them, last and marked "Mailing list". The moment they sign up, ask or book they're
  a guest, on the same record.
- **Add person** asks whether they're a Guest, Owner, Captain, Crew or Broker (Broker for
  a super admin, who also sees "Adding someone to your workspace? Invite them from
  Settings > Workspace members."). Brokers (with their commission %, required) are emailed how to
  sign in at once; a captain or crew
  member once the Make a captain or Make crew form that opens next, which asks for
  notes only, is saved (section 10).
- **A person's page** (`/admin/directory/[id]`) opens whichever of their ids a link used:
  details edited in place, trips and leads, work, the owners they belong to, consent and
  history. A captain's, crew member's or owner's trips show on each trip's own clock. Login
  details' Access row shows their level as its colored badge and
  "Workspace member" (since 2026-12-22; it read "Operations, workspace member" before),
  with Change access for a super admin, or Broker / "No admin or broker access" with a
  super admin's Broker on/off (only off for a deactivated login) and **Add to
  workspace** (since 2026-12-21; "Add to the KOS team" until 2026-12-22).
  - **Your own page** (since 2026-12-22): your sign-in email has no pencil, for anyone,
    super admins included. Under it: "Change your own email in Account settings, with
    a code.", linking to `/profile/settings#personal`, where it's confirmed with codes.
    The server refuses it too ("Change your own email in Account settings, where it's
    confirmed with a code."). Name and phone are edited there as before.
  - An outside broker's page has the **Broker** panel (since 2026-11-06): Rate and
    Zelle (a super admin's pencils), Owed, Paid this year and Clients, worked out as
    Money > Commissions does, and a Clients tab on the right listing their clients. A
    team or admin record reads "Doesn't earn: on the KOS team"; a former broker still
    owed something keeps it read-only, under "No longer a broker".
  - **Consent** says where they stand on texts and marketing email. Since 2026-12-23 the
    Marketing email row reads "Subscribed" (with since when, if there's a yes on record),
    "Unsubscribed" with the day, or "Not sent:" and why ("they're Coastline Concierge's
    client").
    Its ⋯ has Unsubscribe for the KOS team, not brokers. It asks first, since only the
    person can undo it.
  - **The same person twice** (since 2026-12-23): when the email typed on a guest's
    Details belongs to someone KOS has only on the mailing list, it asks "Is this the same
    person?". Same person makes the two records one: the guest keeps their own details,
    the list's fill the blanks, an offer picked for the list's record is theirs, and an
    unsubscribe on either stays. The same happens by
    itself when a guest confirms that address as their login's email, and when staff make a
    trip or a lead with it for a guest KOS knew only by phone.
  - **⋯** (since 2026-11-06 also on a guest or broker record with no login): Make a
    captain, Make crew, then in red Stop being a captain, Stop being crew, Deactivate
    and Delete. Deactivating a broker lists their open trips, which stay theirs.
    Delete shows only when nothing would be lost: no trips or leads, no emails or texts
    sent, no unsubscribe or STOP, no yes to texts, not on an owner's team (since
    2026-12-23 being on the mailing list doesn't stop it: they come off Resend's too); a
    broker's client is a super admin's to delete; a login goes with its guest record and
    its empty broker record. A broker record with no login has Deactivate or Reactivate and Delete
    broker (super admins; Delete only with no commissions and no clients). Each delete
    is logged once, on whoever did it, with the name only (`person.deleted`); no page
    shows that line yet.
  - A guest's **Broker** row (since 2026-11-05) reads "KOS" or "Client of {broker}",
    with a note when that broker can't take work now. Admins read it. A super admin's ⋯
    has Move to another broker (to a broker who takes clients now) and, in red, Unlink.
    Both leave the guest's trips and leads where they are; only new ones follow.
    Each change is on the guest's Activity.
- **The owner face** (`/admin/directory/owners/[id]`): who's waiting on their OK, boats,
  money, team, details and history (section 6).

**Boats** (`/admin/boats`, since wave 3, PORTALS 13.5)
- **The list's filters:** search, Live or Hidden, region (or No region,
  `?noRegion=true`), owner (KOS fleet is one), and No rate. Each row shows where it is, its owner, the
  cheapest rate (an amber No rate chip when there's none) and its status.
- **Set region** (`boat:edit`): tick boats on the page, pick a region in the bar above the
  table, and each moves on its own. One that can't (section 7) stays ticked, listed with
  why; the rest still move.
- **Put live**, in the same bar while a hidden boat is ticked, puts them on the site
  together with the boat page's own checks. An owner's new listing, a boat its owner took
  off the site (or may have: a self-listed boat with nothing on record) and one with no rate
  are left to their pages, where To go live says to check with the owner first.
- **New boat** (+, or `?new=1`) is a sheet: name, owner, region, type, make and model,
  length and guests. It opens the new boat's
  page, where its rates, photos and rules are added.
- **The boat page** (`/admin/boats/[id]`) has the whole boat, each row saving itself:
  - **The header:** Live or Hidden, Instant Book, the owner with
    Change (the Set owner sheet, section 6), how they're paid, and who runs the listing.
    It shows Booked this year and KOS keeps this year, New trip on this boat, Public
    page, and ⋯ with Hide and Delete.
  - **To go live,** while it's hidden: 5 photos, a rate with the owner's net, a region,
    where it leaves from and current insurance, each linking to its block, and Put it live.
    The server refuses a boat with no region or no place it leaves from.
  - **Calendar:** a month (`?month=2026-11`). Click or drag days to block them, and click
    a block to lift it. Under it are the connected calendars (sync state, Retry) and the
    export feed link.
  - **Rates and money:** the margin with a preview, each length's net, guest price and
    margin, "Set by hand" and "Can't be quoted" chips, and the cleaning fee. Fill nets
    from guest prices sets every missing net in one confirm (price ÷ (1 + margin),
    rounded down to the business rules' price rounding).
  - **Booking rules:** region (its open trips go with it, or the change is refused:
    section 7), guests, minimum hours, notice, turnaround, hours and Instant Book.
  - **Listing:** photos, specs, features, description, add-ons, where it leaves from, and
    boarding details and parking, which only booked guests get. An amber line says when the
    place names another region, or its map point is over 150 miles from that region's other
    boats; it never stops a save.
  - **Trips:** the next 5, and All trips (Trips filtered by the boat).
  - **Insurance:** the end date (amber within 45 days), the policy details and its
    document, uploaded as a private file since wave 5 (View the policy signs a short
    link).
  - From 1280px it's in columns; narrower, one column. On a phone the calendar is a
    compact month grid.

**Money** (`/admin/money`). Four pills, the first three with their totals (since wave 5;
Financials replaced Report on 2026-11-18):
- **To collect:** guests' balances, Overdue, Due this week and Later. **Send link** sends
  the guest's trip link to pay what's left (email, and text when they agreed). Copy pay
  link copies it. With no email or texts on file, only Copy pay link. Last, Bank payments
  clearing: balances a bank payment covers, with nothing to send, and not in the tab's
  total. If it fails, the balance goes back to its group. A balance only partly covered
  stays in its group with a "$500.00 clearing" chip and no Send link or Copy pay link
  until it lands (live since 2026-12-30).
- **To pay** (admins):
  - **Send by Zelle,** with Mark sent: owners' Zelle pay (late ones first), then guests'
    hand refunds not sent yet. Mark sent takes the day and an optional confirmation
    number, and emails the owner or the guest unless unticked. It's a super admin's; an
    admin reads "A super admin sends it".
  - **To release,** with Release: direct deposit for trips that are over, and what's held
    in a Zelle owner's Stripe balance, waiting for a super admin's Release; "Approve their
    bank" in its place while the bank waits for approval. It counts in the To pay pill's
    total.
  - **Released:** what a super admin released, with the day the morning run sends it.
    Direct deposit for trips not over yet isn't listed.
  - **Waiting on a decision:** owner pay to set after a cancellation or a dropped boat,
    with **Use $X** (the suggestion) and Set.
  - **Problems:** Stripe balance short, when the next run tops up more than KOS has in
    Stripe (asked only while this tab is open; a failure shows nothing), then payouts that
    failed.
- **Commissions** (admins):
  - **Payroll** for a month, with month arrows: a team record's older commissions, paid
    ones too, in any year. The team earns nothing new.
  - A panel per broker: Team or Outside, their rate, Owed and Paid this year, Mark paid
    for an outside broker (by Zelle), and a row per trip reading Estimate, Owed or Paid.
    Mark paid is a super admin's.
  - **Broker rates** (read-only since 2026-11-06): a row per broker who can earn, "10% ·
    Paid by Zelle" or "No rate set · No commission until it has one", and an older
    record with no login while it's still owed something ("No login · Doesn't earn").
    Team and admin records aren't listed. Each row opens the broker's page, where a
    super admin sets the rate and Zelle.
  - Only a locked commission on or after its payable day can be paid. Each payment is
    on the trip's timeline. The broker gets no message.
- **Financials** (admins; it replaced Report on 2026-11-18): Month, Year or All time,
  with arrows, and All regions or one, when there's more than one to pick: the active ones,
  an off one with trips in the period, and the one picked. Past four they're a dropdown.
  - **The statement:** the trips sailing in the period from Guest pays down to KOS net,
    with trip costs by kind; Owners' boats and KOS fleet beside All trips when the period
    has both. Cancelled trips count what was kept and are counted apart. Then **By trip**
    for a month, **By month** for a year, **By year** for all time. Export CSV gives a
    line per trip, with its region's name, and the total.
  - **Company** (super admins, every region): other income and overhead by category, and
    the company take, KOS net from trips plus other income less overhead. **Add** enters
    an amount once on a day or every month from a month, never ahead. A one-off is
    removed with a reason (a reversing entry; nothing is deleted). A monthly amount is
    changed or ended from a month up to next month; once it has an end it can't be changed
    again.
  - **Money in** for the period by the day it moved: received, refunded, chargebacks
    lost, net. **Booked** by source (the trip's source), by the day it was booked.
    **Commissions by broker:** earned on the period's trips, and paid in it. **Boats**:
    what KOS keeps from each boat (not for all time).
  - **Right now**, whatever the period: guests owe, paid for trips still to sail, already
    sent to their owners, and should be on hand; then **Owed to owners**, owed now and
    for trips still to sail. Right now and Booked don't follow the region.

**Settings** (the gear, `/admin/settings`)
- Since 2026-12-21 a left rail of sections, not a row of tabs (below lg, one row of pills
  above the page): Business rules, Workspace members, Add-ons, Regions, Automations and
  Automated emails, one list, each section shown only to a role that opens it. Each page
  is titled with its section's name, with its New … in that title row. Campaigns, the
  Mailing list and the Blog were its Marketing group until 2026-12-22; they are the
  Marketing pill now (below).
- **Business rules:** the settings in section 5.
- **Workspace members** (`/admin/settings/members`, since 2026-12-21; PORTALS 3.5; it
  was Team at `/admin/settings/team` until 2026-12-22, renamed before it was pushed, so
  no redirect): KOS's own staff with their level (Super admin, Admin, Operations,
  Finance, Marketing) and status (Active, listed under Members; Invited; Deactivated).
  Admins, super admins, Operations and Finance read it; a super admin invites (Invite
  member), changes a level or takes it away, resends or withdraws an invite and
  deactivates. Each level shows as its colored badge (the Directory's role chip) with
  two short lists, Can and Can't, in the Access levels panel and on the Invite and
  Manage cards (since 2026-12-22; a paragraph and an "Opens …" line before), each line
  checked against the permissions by a unit test (`TEAM_ACCESS_LISTS`).
  Every change here emails the super admins (since 2026-12-22, section 8).
  Search still finds it by "team" or "staff". It replaced People's Staff
  pill and Add person > Staff, whose code went on 2026-12-22 (the role checklist, and the
  roles Add person's login could be made with: it now makes a captain's or crew member's
  login with no role, whatever is sent).
- **Add-ons:** the old page, moved. Its dialog's Delete shows only to admins and super
  admins (`boat:delete`, since 2026-12-22); Operations switch an add-on off with Active.
- **Regions:** each region's name, months, time zone, boats and trips, and On or Off, with
  New region (section 7). It says how many boats have no region and opens them on the
  Boats list.
- **Automations:** each job's last run (section 9).
- **Automated emails** (`/admin/settings/emails`): what guests, owners and captains get
  without anyone pressing Send, and when, each opening a preview made of sample details with
  Send test email. Sign-in emails, team alerts and the welcome email (Marketing's) aren't on
  it. Admins, super admins, Operations and Finance open it, and nobody edits the words
  there: they're in the code. Off the live site a test goes only to an `ADMIN_ALERT_EMAIL`
  address or one at @resend.dev; anything else is refused.
- Business rules, Regions and the mailing address are a super admin's to change; an
  admin reads them, with "Read-only" in each panel's aside.

**Marketing** (the last pill, `/admin/marketing`, since 2026-12-22; PORTALS 3.3)
- The same left rail as Settings, with **Calendar** (since 2026-12-23), **Idea Studio**
  (2026-12-24), **Campaigns**, **Offers** (2026-12-23), **Mailing list** and **Blog**, for admins, super
  admins and Marketing. The pill opens the viewer's first section (the Calendar) and lights
  on every Marketing page. The older addresses (`/admin/blog`, `/admin/settings/campaigns`
  and `/admin/settings/blog`) are gone, with no redirect. An Overview page was here for a
  day and went on 2026-12-23 (Aidan); an Analytics page may come later (BACKLOG).
- **Campaigns and Blog:** the old pages, moved (`/admin/marketing/campaigns`,
  `/admin/marketing/blog`). Since 2026-12-22 Campaigns and the campaign page have
  loading skeletons, and a campaign's status and a post's share one tag style: Sent and
  Published green, Scheduled blue, Draft (and Archived) neutral. A Scheduled news post needs
  a publish date and goes up by itself, within 15 minutes of it (section 9).
- **Campaigns since 2026-12-22:**
  - **The status is the one stored.** A schedule whose time has passed stays Scheduled,
    with "sending now" after its time, until `marketing-sync` asks Resend (section 9). One
    Resend still calls "draft" goes back to a draft only an hour after its time, since a
    schedule Resend hasn't started may read "draft" too. The dev site runs no crons, so
    there it stays Scheduled unless someone calls the job. A schedule Resend didn't answer
    has no broadcast, so nothing ever moves it: its page says "Schedule not confirmed" and
    to check Broadcasts in Resend before duplicating it, with no Cancel schedule. A send
    Resend never answered says "Not confirmed as sent", with the same advice.
  - **Saving.** A draft saves a moment after each change, one save at a time, always the
    newest words; also when the tab is hidden, when the page closes (the browser asks
    "Leave site?" while a save is due) and once more when you leave inside the app, with
    a toast if that last one fails. Nothing counts as saved until the server says so, so
    a send and a test never go out with words it doesn't have. An unexpected failure is
    tried again after 2, 4, 8 and 16 seconds, then every 30, with "Not saved. Retrying…".
    A save refused for a reason (a link that isn't https://) isn't repeated:
    "Not saved: …", with the field marked, until the next change. Send test email and
    Duplicate then give that reason ("Test email not sent", "Campaign not duplicated") and
    put the cursor in that field; "Try again in a moment" is only for a save still being
    tried. When the campaign was sent or scheduled meanwhile, from another tab, the page
    says so with View campaign, and Duplicate still copies it, as it was saved: the
    toast says the duplicate doesn't include the latest changes.
  - **SMS (2026-12-24).** A draft has an SMS panel under its email: Add SMS opens a
    message field with its length ("142 characters, 1 message") and the text as phones show
    it. It says how many SMS subscribers the audience has, and Send test SMS texts the
    mobile number on the sender's own login. The review names the recipients, when it
    starts and about what it costs. A sent campaign shows Recipients, Sent, Delivered,
    Failed and Unsubscribed, and Cancel SMS while it's still going. On the live site the
    panel says "SMS isn't connected yet." until Twilio's messaging service is set.
  - **What stops a send** shows on the draft's page, each with its fix (its layout is
    below). People who still have to come off Resend's list hold every send, with "Sync
    contacts". A missing mailing address is typed in right there by a super admin
    (`settings:edit`); anyone else reads "A super admin needs to add the mailing address."
  - **Duplicate**, on every campaign whatever its status, copies it into a new draft by
    whoever pressed it: subject line, preview text, headline, body, image, button, audience
    and offer, named "… (copy)", with no schedule. A draft saves first.
  - A sent or scheduled campaign says when it went or goes, to which audience and by whom
    (from the history log; an older send has no name).
  - **Cancel schedule** asks first ("The campaign will not be sent. It returns to your
    drafts.", Keep schedule / Cancel schedule). It deletes the broadcast in Resend, which
    cancels it, and the campaign is an editable draft again with no broadcast, time or count: the next Send
    makes a new broadcast. If Resend has sent it or is sending it, the cancel is refused
    ("This campaign has already been sent and can't be cancelled." or "This campaign is
    already sending and can't be cancelled.") and nothing changes. There's no clock check of our own
    any more: Resend decides. Off the live site it only cancels a campaign that goes to a
    test list, since a copied database can hold a real one.
  - A new draft has no name; screens show "Untitled campaign" in grey, and Resend gets
    the name, else the subject, else "Untitled campaign", as the broadcast's name.
  - Sending, scheduling, cancelling a schedule and deleting a draft are logged on the
    staff member who did it (`campaign.sent`, `campaign.scheduled`,
    `campaign.unscheduled`, `campaign.deleted`), even when Resend didn't answer a send.
    No timeline lists them. Like any event a staff member made, they stop that login
    being deleted (deactivate it instead). The hourly job's changes aren't logged, except a
    campaign Resend sent to nobody (`campaign.failed`, on whoever sent it).
  - "Send to N recipients" counts the people Resend already has when it goes now, or before
    the next hourly sync, and the whole audience when it goes later (`reachable`). The page
    names how many aren't synced yet, and stops a send that would reach none of them.
  - Off production, "Send to N recipients", the audiences' sizes and the stored recipient
    count count only the …@resend.dev subscribers, the only ones in the "[test]"
    segments. The Mailing list's numbers count everyone. A
    draft says so under its audience, and an audience with none is blocked with "Only test
    addresses (…@resend.dev) receive campaigns from this test site, and this audience has
    none."
  - Someone who still has to come off Resend's list, because they unsubscribed or the rule
    now leaves them out, blocks a send in the same words on the draft's page and from the
    server: "2 contacts have to be removed from Resend, the email service, before this can
    be sent." Toasts count one contact in the singular.
- **Campaigns since 2026-12-23** (rule 14.7):
  - A campaign can carry an offer. The email, the preview and the test show the code, what it
    gives and the last day to book, and the button is "Book with HOLIDAY" unless the team
    typed its own. Send is refused, with what to do, when the code won't work on the day it
    goes out, when the email has nothing to press in it (no offer, button, link, address or
    phone number), and when someone changed the campaign since the page was opened.
  - **New campaign** starts from a template (Holiday offer, New boat, Blank email) or from
    a past campaign to duplicate. Holiday offer takes the one offer open to all customers;
    with none, or several, the draft asks for it. What only the team knows is a gap, "[add
    the boat's name]", and Send waits until it's filled in.
  - A draft can be planned for a day on the calendar. That sends nothing.
  - **A draft's page** has four panels: Details (campaign name, audience and promo code, side
    by side), Content, Schedule and Social posts. A panel's title says only what's wrong
    with it ("Missing subject line"), and the email is beside them as people will see it, with
    Send test email. A bar at the bottom always
    shows what's missing and whether it's saved. Its gold button is always Review and send:
    while something is missing it goes to the first of it, and every field left says what
    it needs. What no panel can put right by filling in a blank (no mailing address,
    contacts to remove from Resend, an offer that won't work that day, nobody on any list)
    is in the amber Needs attention block at the top, each with its button. Schedule for
    later puts the date on the calendar at once; its time isn't kept until it's scheduled,
    so a draft opened again asks for it.
  - **New offer**, the last choice in a draft's promo code list, saves the draft first (and stays, saying why, if that
    save is refused), and brings the new offer back into the same draft.
  - **Review and send** opens a dialog with the audience, the offer, the subject line and
    the send time, and the one button that does it ("Send to 1,204 recipients", "Schedule
    campaign"). New contacts not yet synced get "Sync contacts" there. A refused send says
    why in the dialog: "Campaign not sent" only when that's sure, else "The campaign may
    already be sending", and the page then shows what became of it.
  - **A sent campaign's page** leads with four figures: Delivered, Open rate, Click rate
    and Bookings with its code (the dollars only for `trip:view-economics`). Under them,
    Deliverability (Bounced, Spam complaints, Unsubscribed, each Normal or High), Details
    and the email itself. Its gold button is Duplicate. A scheduled one says when it goes
    and to about how many.
  - **Welcome email** (`/admin/marketing/welcome`, opened from Campaigns): Turn on or Turn
    off, how many were sent and booked with its code, who gets it and when, the offer in
    it, its content, and the email as people get it today, with Send test email. The switch
    and the offer save at once, each apart. The content (since 2026-12-24) is a campaign's
    fields, and saves with Save changes, since the next person who signs up gets what's
    saved; Turn on saves it too. Restore default brings back KOS's own words. With no mailing
    address nothing goes out, and the page says so with the fix.
  - **Calendar** (`/admin/marketing/calendar`), where Marketing opens, shows a month of
    campaigns, social posts and offers, and starts a campaign or a post for a day. What it
    holds is in PORTALS 3.3.
  - **Social posts** (rule 14.8): what the team plans to put on Instagram, Facebook, TikTok
    and YouTube, each with a title, its channels, a day, a time if there is one, a caption
    and a picture; since 2026-12-24 also a format and a visual direction, a caption from
    Generate, and for whoever posts it Copy caption, Download image (cropped by ImageKit to
    1080 x 1350, 1080 x 1080 or 1080 x 1920) and, on a phone, Share. It can belong to a campaign, whose page lists it. Somebody posts it, then presses
    Mark as published. One whose day has passed says Overdue until then.
  - **Fleet photos (2026-12-24)**, beside Upload image in a campaign, the welcome email and a
    post, picks one of a boat's own photos: its address is saved, nothing is copied. An email
    draws its image at most 1200 pixels wide, whatever was picked.
  - **Key dates on the Calendar (2026-12-24):** US holidays, the Miami Boat Show and the Grand
    Prix (`domain/key-dates.ts`; the events are typed in each year).
  - **Publishing through Buffer (2026-12-24)** is built and waits for KOS's Buffer account
    and its key (`BUFFER_API_KEY`, production only; BACKLOG 7). Until then a post's sheet says
    nothing of it, and Settings > Automations has one row, "Social publishing". It has never
    run against the real Buffer.
  - **Idea Studio (2026-12-24)** writes post and email ideas from the fleet, the offers, the
    calendar and the brand voice (rule 14.10, PORTALS 3.3). A boat is in season in its
    region's months from Settings > Regions, or all year where none are set. It needs
    `ANTHROPIC_API_KEY`, the KOS Agent's own.
  - A sent campaign keeps Resend's counts, asked for every hour for 30 days and again when
    someone opens it. Resend's first answer, 0 of everything, isn't kept: every page says
    the results aren't in yet. Until Resend's sending domain has open and click tracking on,
    a campaign's rates say tracking is off, never 0%.
- **Offers** (`/admin/marketing/offers`, since 2026-12-23): the promo codes, in one table
  under All, Active, Scheduled and Ended.
  - **Each row** shows the offer and its code, the discount, who can use it, its dates,
    Redemptions (trips with it that aren't Lost or Cancelled, against the limit), Bookings
    (Reserved or later) and its status: Active, Scheduled, Expired, Limit reached or
    Deactivated. What's about to run out is said in amber ("3 remaining", "Ends today").
    Copy link gives `/offer/CODE`. An active or scheduled offer's page has a Share panel
    (since 2026-12-24): the link its emails carry, and its QR code as a PNG or an SVG. Visits
    aren't counted.
  - **New offer** (admins and super admins) has two panels. Offer details: the promo code,
    the offer's name, and a percentage or a fixed amount. Availability: its dates, who can
    use it and how often, and whether the website shows it. Enter in a field creates it. The Summary beside the form works one example, after card fees:
    a $1,150 charter, what the customer saves and about what KOS keeps. The bar at the
    bottom says what's missing, and Create offer goes to the first of it. When KOS would
    lose money the bar turns amber and asks for a second press; it never refuses.
  - **One offer's page** has its redemptions, its bookings, its revenue with what KOS keeps,
    and its end date; then its trips, the campaigns with it and its specific customers, with
    its terms beside them. Admins edit it, deactivate or activate it, duplicate it, and
    delete one no trip and no email has. While a trip has it, or once it was emailed, the
    code, the discount, the minimum charter price and who can use it can't change. It can't
    stop, or get another end date, before a scheduled campaign goes out with it.
  - **Marketing** see the table, both counts, the terms and the campaigns, never the money,
    the customers or the trips.
  - Creating, changing, deactivating, activating and deleting are logged on the staff
    member who did it (`offer.created`, `offer.changed`).
- **Mailing list** (`/admin/marketing/mailing-list`; its own page since 2026-12-21, it
  was People's Mailing list view): everyone who gets marketing email, and everyone who
  unsubscribed. People the rule leaves out (14.2) aren't on it. Admins, super admins and
  Marketing open it (`marketing:send`, as Campaigns). A row opens the person for those who
  open person pages; Marketing's rows don't open. Since 2026-12-23:
  - **The page:** search by name or email; All, Subscribed and Unsubscribed with their
    counts; a list picker, each list with how many are subscribed. Columns: Contact
    (the name over the email), List (where KOS first got them), Status (with the day they
    unsubscribed) and Date added (the day they said yes and how, else the day KOS first
    had them). The hourly job keeps Resend up to date, so there's no Sync button here any
    more.
  - **Add contacts** (gold, by the title) starts with "Only add contacts who agreed to
    receive marketing email." and nobody is asked how or when they agreed.
    - **Import file:** a CSV of up to 20,000 rows, with a list name taken from the file's
      name. The sheet's Import summary counts what it will do before anything is saved (New
      contacts 4,102; Already in KOS 688, not changed; Skipped 27) and why: no email, a
      broken or throwaway address, a booking site's, under 18, marked unsubscribed in the
      file, or repeated. File details names the columns it read. What it can't read for
      certain it lists in an amber block, for staff to fix. People who work with KOS or
      have a deactivated login aren't added (Not eligible). It goes in batches with a
      progress bar, and Resume import picks up where a stopped one left off. Importing the
      same file twice does no harm. A title above the headings is left out.
    - **Who said no.** A column about marketing email ("Email Marketing", "Subscribed",
      "Unsubscribed") is read for its yes and no, and File details names it as the Opt-out
      column. Nobody is guessed at. Someone whose cell is neither a yes nor
      a no ("Unknown") is neither added nor unsubscribed, and the sheet lists them. When KOS
      can't tell what a yes in the column means ("Subscribed / Unsubscribed"), or can't read
      any of its answers, it names the column and the button stays off until the file is
      fixed. "In" and "Out" are read as answers too, and a column headed "Email in/out",
      "News in/out" or just "In/Out" goes by them; a yes, a no or a date in one holds the file.
    - **Import as Unsubscribed** makes the file unsubscribe people instead. With a column
      that marks who is out, that's only the ones it marks. With none, or one that marks
      nobody, it's everyone in the file, and the amber block says so ("No opt-out column
      found"). An address that looks mistyped is unsubscribed as it stands, and the sheet
      lists it. The amber block says "This can't be undone" first. A tag ("boat show,
      unsubscribed") marks only who has it. Someone new goes in
      already unsubscribed, so no later list or booking puts them back on.
    - **Single contact:** an email, and a name if there is one. Someone KOS already has is
      left as they are, and the sheet says where they stand ("This contact unsubscribed on
      Wed, Oct 28. Only the contact can resubscribe.").
  - **Unsubscribe** (the row's ⋯) asks first: "This contact will stop receiving marketing
    email. Trip emails aren't affected. This can't be undone: only the contact can
    resubscribe." It never changes text consent.
  - **Export contacts** (the ⋯ at the end of the toolbar) saves what the filters show
    as a CSV, up to 15,000 contacts. It's logged on whoever did it, with the count and the
    filter (the list as `customer.source`, not its name on screen).
  - **Sync unsubscribes** (the same ⋯), once, finds unsubscribes KOS missed (a webhook
    that never came). It reads Resend's "KOS · Everyone" segment 100 at a time ("[test] KOS ·
    Everyone" and only …@resend.dev addresses off production), paced like the sync, and
    records, as Resend's, each one Resend shows unsubscribed whom KOS doesn't have as
    unsubscribed, with nothing waiting to sync. They count as synced, so no campaign waits
    for them; anyone with a change still waiting is left to the sync, which reads Resend
    first. It shows "Syncing unsubscribes…", with the count once the first contacts are
    read, then a line such as "4,790 contacts checked, 3 newly unsubscribed"; if it stops,
    why in plain
    words ("The email service is busy. Wait a minute before you retry." or "The email
    service rejected the request. Try again later.", Resend's own message in the server log), with Retry,
    which carries on where it stopped. It never makes a segment.
  - **Sync contacts** (only beside what needs it: on a draft and in Review
    and send) speaks the same plain
    words: "Sync stopped: The email service is busy. Wait a minute before you retry." (or
    "Something went wrong. Try again in a minute.", or, while the hourly sync
    or someone else's is going, "A sync is already running. Try again in a few minutes."),
    and for contacts the email service won't take, "The email service rejected 1 contact
    (ro…@example.com)." or "rejected 3 contacts, starting with …", with the address masked.
    Resend's own message goes to the server log and the hourly job's notes, never to the
    page.
- **What Resend tells KOS** (`/api/webhook/resend`, signed with `RESEND_WEBHOOK_SECRET`).
  Each of these unsubscribes the customer, as the welcome email's own link does (section
  8): an unsubscribe in Resend (`contact.updated`),
  a contact deleted there (`contact.deleted`), a spam complaint (`email.complained`) and,
  since 2026-12-22, a campaign email that bounced for good (`email.bounced` with the
  broadcast's id and bounce type Permanent), logged as "Marketing email: unsubscribed,
  their address bounced" (source `resend:bounced`). A booking email's bounce, or a soft
  one, changes nothing. Since 2026-12-22 an unsubscribe or deletion Resend reports on the
  contact KOS last synced, with nothing else waiting, counts as synced at once (a
  deleted contact's id is forgotten), so it no longer holds a campaign until the hourly
  sync, but only when it happened more than a minute after KOS last pushed that contact:
  that push may have set them back to subscribed in Resend. A complaint, a bounce, an
  unsubscribe from before the last push and anything else reach Resend with the next
  sync, and a push that finds the row changed meanwhile leaves it waiting for the next.
  Only the person's own newer yes (News and offers in their profile) stands against one
  of these that reaches KOS late (since 2026-12-23).

**Reports**
- **Booked** means Reserved, Confirmed and Completed (6.8), counted by the month the
  trip sails, in its region's time (15.1, 15.4).
- **KOS keeps** (15.2) is what the guest pays, minus tax, owner pay, captain cost,
  add-on costs and other costs. **KOS net** is KOS keeps less broker commission and
  Stripe's fees. A cancelled trip counts what KOS kept (15.3). These are PORTALS 2.2's
  words, in the code too (`kosKeepsCents`, `kosNetCents`).
- Since 2026-11-18 every report adds up the kept figures (section 5). A trip being
  recalculated is left as it was, and the page says how many there are.
- **The KOS Agent** (`/admin/assistant`; "the assistant" until 2026-12-24) answers questions
  with read-only tools: search trips, a trip's details, search leads, the months' figures,
  upcoming departures, the action queue, fleet leaders, and for admins campaign results and
  offers. It opens from the top bar, the account menu on a phone, and search. Its answers show
  no images and link only to the admin and kosyachts.com. Each person has 60 messages a day and
  the team 200 (`ai_use` counts them, never what was asked). Since wave 5 they read Trips'
  lanes and Next, the Dashboard's Upcoming trips read (30 days on the page; the tool
  passes its own span, 7 by default) and Needs you (the bell's). Searching trips and the
  months' figures take a region by its name or id, and an unknown one is answered with the
  names there are.

---

## 12. What carried over unchanged

- The marketing site: about 30 public pages, the news blog, and Google reviews as
  testimonials.
- **The experience pages, rebuilt 2026-12-29** (Aidan): `/experiences` and one page each for
  sandbar days, watersports, sunset cruises (new), special events, fishing and term
  charters, all one design (`features/_marketing/experiences/`, the words in
  `experiences.ts`). Each has a photo and a statement, what the day is like, how a request
  works, what every charter includes (the FAQ page's answers), the other experiences, and a
  request form of its own beside it: name, email, phone, date, guests, budget, notes, plus
  the page's own question (activities on watersports, the occasion on special events, half
  or full day on fishing, length and destination on term charters). The form lands as a
  lead that names the experience (section 3). The pages promise only what every charter
  includes: no prices, and nothing about one boat's gear. They list no boats, apart from the
  term charters page's row of boats staff marked for term charters; picking boats per
  experience (a staff tick on each boat) is for later. The home page's Sunset cruises tile
  now opens its own page.
- **The home page** (2026-12-30): the photo with the headline and the search, and under
  the search a row of popular places (the first six of the places list below), each
  opening its search. Then the Featured Fleet first, so boats come before anything else,
  then "Ways to spend the day" (the experience photos), guests, destinations, brands,
  reviews and the request form. The photo is `public/images/hero-island.jpg`, free to use
  from Unsplash (photo 8d4853bc65ce). It is on trial: the dev site shows it, and the live
  site keeps the Miami skyline (`hero-bg.jpg`) until Luke has seen the new one on dev
  (`HeroPhoto` in `HeroSection.tsx`; the losing photo and its branch are deleted then).
- **The public menu** (2026-12-30): Explore, Contact, Sign in. Contact opens a short list:
  call, email, send a request (the home page's form) and Questions and answers (the FAQ).
  List your boat left the bar: it is in Explore under Owner Services, and in the footer.
- **A boat card's Instant Book** is a white tag with a gold bolt on the photo's top left
  corner (2026-12-30; it was a green pill on a row of its own).
- Boat search with the map and filters, and the boat pages.
  - **The list loads as it's scrolled** (Luke, 2026-12-29): no page numbers. The first 12
    boats come with the page and each next 12 load as the end comes near
    (`GET /api/boats/search`, the page's own filters and order), with their pins added to
    the map without moving it. "Show more boats" does the same for a keyboard, a lot that
    fails offers "Try again", and a long list ends "That's all 173 boats." Coming back from
    a boat's page finds the list as long as it was left, at the same place. An old link's
    `?page=` shows the list from the top.
  - **Size and Budget on the filter bar** (Luke, 2026-12-29): two chips beside Filters,
    one pick each (Up to 40 ft, 40 to 60, 60 to 80, 80 and up; Under $1,500, $1,500 to
    $3,000, $3,000 to $5,000, $5,000 and up, on the "from" price, 4.1). The boats change
    at once; a chip that's on is navy, reads its range, and takes it off with "Any size" or
    "Any budget". The full Filters panel offers the same ranges
    (`features/search/lib/quick-filters.ts`).
  - **The places it offers** (the menu, the footer, the home page's tiles and a search with
    no results) are one list, worked out from the live boats: Miami, Fort Lauderdale, Naples
    and West Palm Beach by their area on the map, and every other region that's on and has
    live boats. Nothing is typed in by hand.
  - A region's place opens `/boats/search?region=<id>`: its name heads the results and shows
    as a filter that can be taken off. A region that isn't there finds nothing.
  - A place typed without picking a suggestion takes Google's first one, or says "We couldn't
    find that place. Try a city or town nearby."
  - No results offers the places and "send us a request", the home page's form.
- `/sitemap.xml` and `/robots.txt`, built by the app (`app/sitemap.ts`, `app/robots.ts`): the
  site's own pages, every live boat and every published post, worked out again at most once
  an hour. The old `/sitemap-0.xml` and `/server-sitemap-boats.xml` redirect to it. Off the
  live site, `robots.txt` asks search engines to read nothing.
- Boat makes and models (an "Add" for staff, "Other" for owners), media uploads, add-ons.
- Better Auth accounts and sessions, the cookie banner (analytics only after Accept),
  and owner accounts with invites.
- Marketing email on Resend, now reading and writing customers. Campaigns are in
  Marketing > Campaigns, and the list is Marketing > Mailing list. Each person keeps the
  list they first came from.

**Look and feel**
- `app/globals.css` holds three themes: the site (light, navy), admin (dark, gold, under
  `data-admin-theme`) and owner (the site's light theme made warm, under
  `data-owner-theme`). Components use semantic colors only (`bg-card`,
  `text-muted-foreground`, `bg-success-soft`), never fixed shades.
- To add a color: a `--x` in `:root` and in the admin block, and in the owner block when
  the owner portal needs its own value, plus `--color-x: var(--x)` in
  `@theme inline`. Never put `var()` inside the plain `@theme`.
- Admin and the broker portal share one top bar (`shared/admin/components/AdminShell.tsx`).
  Since 2026-12-22 the admin has seven pills (Marketing joined) and the gear (section 11). The broker portal has
  four (section 11). Every pill shows its name.
- Admin pages use the glass kit (`shared/admin/components/glass.tsx`: `GlassPage`,
  `GlassHeader`, `GlassPanel`, `GlassStat`). The owner portal uses the same kit in the
  light owner theme (since 2026-10-30).

---

## 13. The data on the `dev` database (2026-10-23)

This is the dev data after the move. It's small. Production's numbers are kept outside
this repo (section 16.1).

| | Count |
|---|---|
| Trips | 5: 2 Completed, 2 Lost, 1 Reserved |
| Inquiries | 1 (Converted) |
| Customers | 110 (108 linked to an account) |
| Users | 287 |
| Boats | 224: 173 active (156 Miami, 10 Connecticut, 7 Chicago) and 43 with no region, all off the site |
| Boats under KOS's own record (named KOS fleet since 0090) | 223 of 224 |
| Ask or Pre-approved (0091 to 0098) | Dropped by 0098 (2026-11-10, trial only): every boat's owner is asked |
| Owner OKs recorded | 3 saved as by phone (0091); 2 automatic on KOS fleet trips KOS-1006 and KOS-1007 (Confirmed, Nov 12), kept as history |
| Rates | 548, of which 4 have an owner net |
| Payments | 4 succeeded, 2 cancelled (the pending one was a stale checkout, closed on 2026-10-26) |
| Owner payouts | 2 (1 held, 1 paid) |
| Brokers | 3 |
| Messages | 1 (a team alert) |

Migrations 0084 to 0114 are applied here, so the old tables are gone. Before 0088
dropped it, the rebuild's log held only region notes (224), boats taken off the site for
having no region (42), one history payment, one open payment on an old trip, and one
mismatch with the old spreadsheet's paid figure.

Counted again on 2026-12-19: 229 boats, 223 of them under KOS fleet, and 12 trips. The
other rows were not counted again: their numbers are from 2026-10-23.

Since 2026-10-26: 0090 renamed the house record KOS fleet and turned Greece off. Wave
0's proof left 6 `job_run` rows and 10 test `stripe_event` rows (one unprocessed on
purpose), and closed trip 1002's stale checkout.

Since 2026-10-27: 0091 added the owner's answer columns (PORTALS 12.1). Its backfills
made the 3 recorded OKs by phone, and KOS fleet and Instant Book boats Pre-approved. No
boat has changed owner: Luke's list isn't in. Then 0092 added
`boat.insurance_document_url` (PORTALS 13.6), empty on every boat. No owner has been
asked on this database. Then 0093 added `commission.locked_at`, `payable_on` and
`paid_via` (PORTALS 13.7). There are no commission rows: the one trip a broker brought is
Lost, so nothing was backfilled.

Since 2026-11-04: 0094 dropped the columns, table and indexes nothing used (SCHEMA §6).

Since 2026-11-05: 0095 added `customer.broker_id` and dropped the trip's old broker
column (SCHEMA §6). On this database it linked no guest: no broker who signs in had
brought a trip or logged a lead. KOS-1002, assigned to the test broker for a guest who
isn't their client, became Unassigned. KOS-1005's commission, owed to Aidan's team
record, was cancelled ("the KOS team doesn't earn commission"). The guest "test"
(KOS-1001, brought in by someone who has no login) stays KOS's. Now: 7 trips (2
Completed, 2 Confirmed, 1 Reserved, 2 Lost), 3 leads, 111 customers, none of them a
broker's client yet, and 1 commission row, cancelled.

Since 2026-11-06: 0096 added `user.first_signed_in_at`, a login's first sign-in (SCHEMA
§6). Its backfill marked all 288 logins: 2 dated by their first session, 286 by when they
were made (a guess). No login reads differently: none was "Not signed in yet" before or
after.

Since 2026-11-10: 0098 dropped the boats' Ask or Pre-approved setting (SCHEMA §6). It
changed no trip: KOS-1006 and KOS-1007, both Confirmed on KOS fleet boats, keep the OK
recorded automatically before it, as history.

Batch 9 (2026-11-10, applied to the trial 2026-11-10): 0099 adds the Release on `trip_boat`, what a
super admin approved on `owner_account`, and `commission.basis` (SCHEMA §6). Nothing is
released or approved by it: the one Stripe-ready owner ("Test Owner") and every Zelle on file wait for
a super admin's Approve, and every trip boat's pay for a Release. The one commission row
(cancelled) keeps the old basis, KOS keeps.

The finance work (2026-11-17 and 18, applied to the trial): 0103 added `trip.booked_at`
(filled for booked trips from their history) and dropped the channel's default; 0104 added
small constraints (`boat.featured` not null, add-on prices not below zero); 0105 added
`trip_figures` and `trip.figures_stale_at`; 0106 the two company tables (SCHEMA §6); 0107
(2026-11-19) renamed `trip.channel` and `inquiry.channel` to `source` with Luke's list. `npm run db:figures` then filled the figures: on 2026-11-18 its `--check`
(on a copy of the trial) compared all 11 trips and ended "All current."

Test people (decided 2026-11-06, not run yet): `database/scripts/clear-trial-test-data.ts`
deletes a list Aidan approved, kept outside the repo (it refuses production, dry-runs by
default, and `--apply` runs one transaction that re-checks each row's history and rolls
everything back if any has some): 15 test logins and their 8 guest records, one test
boat and two test owners. It also retires an old team broker record still marked active
(as taking the role away would have), clears one placeholder phone and fixes one boat's
length (521 ft to 52). It keeps the test broker,
Test Owner and its boat, Kos Admin, the iPhone app's test login, the test guests on
KOS-1001 and KOS-1002, all staff, the placeholder captains and crew, and KOS fleet. The
broker record with no login is left for trying the new ⋯ (Deactivate, Reactivate, then
Delete broker). Update the counts above once it has run.

The journal's 0088 row holds the hash of an earlier draft of the file. The schema
matches the final file, and nothing reads the hash.

---

## 14. Not built yet

These were left out of the rebuild on purpose (ARCHITECTURE section 13, #32).
- **A rate for one trip.** A trip's commission is its broker's usual rate, frozen at
  booking; one trip can't have its own (PORTALS 8.3). There's no second, "worked"
  commission: only the client's own broker earns (Luke #16).
- **The QuickBooks export** (15.5).
- **Charging a saved card** on the due date (8.1).
- **Trip credits** after weather (9.4).
- **Check-in for captains and crew** (12.4). Captains have their dashboard and, since
  2026-11-06, crew have Crew trips: each lists their booked trips, nothing more.

Other things that aren't there yet:
- Euros for Greece (Luke #9). Everything is in US dollars.
- A boat flag for big yachts with their own crew (Luke #10). A KOS captain is required
  before Confirmed.
- A W-9 for owners paid by Zelle (1099s).
- More messaging: a captain's own thread with the guest, owners in a trip's
  conversation, texts for guests who agreed to them, the iPhone app, attachments
  (BACKLOG, "Left open by messaging").

**Known gaps** (each is in `docs/BACKLOG.md`)
- Promo code tries, the KOS Agent's and Idea Studio's per-minute limits and tests of the
  automated emails are counted in each server's memory, so those limits don't hold across
  Vercel's servers. The rest are counted in the database (section 10).
- Captain double-booking is checked by the app, under a lock, not by the database.
- The Trips list works out each row's Next in code, so the Waiting-on filter and the Open
  lanes' order load every candidate row. Fine at KOS's size.
- Search by amount reads every trip that can still owe, 500 at a time, because money is
  worked out in code. Fine at KOS's size.
- Crons run only on Vercel production, so off it nothing flags a late job, closes stale
  leads or escalates a no unless someone calls the jobs.

---

## 15. Waiting on Luke, the lawyer and the accountant

The app is built with the default for each. Most are settings, so they can change
without new code.

**For Luke** (BUSINESS-RULES section 16)

| # | Question | Built as | Where it lives |
|---|---|---|---|
| 1 | The deposit | 50% of the total | Settings |
| 2 | When the balance is due | 7 days before the trip | Settings |
| 3 | How long a quote holds the date | 48 hours | Settings |
| 4 | What the 3.99% fee is charged on | Charter, cleaning, add-ons and other lines, after the discount | Code |
| 5 | Fuel | Included in the price | — |
| 6 | The captain | Included in the charter, not a line | — |
| 7 | Owner pay on a cancelled trip | Their share of the money KOS kept, suggested, and staff confirm it | Code |
| 8 | Discounts | The KOS team only; brokers price at the rate card or above. Discount codes: rules 4.4 to 4.10 | Code |
| 9 | Greece | US dollars everywhere | Code |
| 10 | Big yachts with their own crew | A KOS captain is still required | Code |
| 11 | Boatsetter and GetMyBoat bookings | A KOS trip with no service fee, paid by the platform | Code |
| 12 | What owners see | Date, time, boat, guest count and occasion, and since 2026-11-09 (Luke's A2) the guest's name, email and phone and the price KOS charged; the answer link shows the first name only (section 6) | Code |
| 13 | Affirm and Klarna | Off | Stripe's payment method configuration |
| 14 | A chargeback after the owner was paid | KOS absorbs it | Code |
| 15 | Reminder and alert timing | 3 days before the due date and on the day; "not confirmed" 48 hours before | Settings |
| 16, 17 | Broker commissions | Only the client's own broker earns (Luke decided #16), on the trips assigned to them, at their own rate, a share of the trip price, frozen at booking; paid the day after the trip (section 5) | Code; each broker's rate on the broker's page (the Broker panel, super admins) |
| 18 | Boats outside KOS's regions | Off the site until staff give each a region. A super admin can add one | Settings > Regions, and the boat page |
| 19 | Rounding guest prices | Up to the nearest $5 | Settings |
| 20 | Broker commission on a cancelled trip | The frozen rate on what KOS kept after refunds, payable the day after the cancel (section 5) | Code |

Luke also has to give:
- **The list of which boats belong to whom.** Today 223 of 229 dev boats sit under KOS's
  own record (counted 2026-12-19). After the cutover, staff move each one with "correct
  owner".
- **His read of the prod rehearsal** (16.4): the report (regions, owners, overlaps, the
  paid history), who the first scheduled runs would email, the boats whose insurance
  date has passed, the owners who'd get a statement, and the guests whose old proposal
  link will ask for a login.
- **Owner nets** for the rates of boats KOS manages for other owners. Staff can fill
  these in. Without a net, such a boat can't be quoted or Instant Booked until staff set
  its owner pay by hand. KOS's own boats need none.
- **Who owns the 92ft Leopard**, so trip 1003's $4,500 payout can be put right
  (BACKLOG, Waiting on Aidan, "Luke's list").
- **The 7 live boats with no rate:** rate them or hide them (BACKLOG, Waiting on Aidan,
  "Luke's list").

**For the lawyer**
- The service fee: its name, its wording, and showing the full price up front (4.1, 4.2).
- Passengers for hire: captain licenses and passenger limits by boat (3.5, 12.2).
- Texting consent and STOP (14.1), and marketing email being on by default (14.2, since
  2026-12-23): one line where people give their email, and an unsubscribe link in every
  one. Contacts on the old list are marked `legacy:<list>`, which nobody needs any more.
  If the lawyer wants a yes on record after all, the rule is written in one place
  (`features/marketing/domain/mailable.ts`, and the same in SQL beside it).
- Privacy and cookies (14.3).
- The public terms, cancellation and privacy pages must match the business rules.

**For the accountant**
- Taxes on charters in each region (sales tax in Florida, Illinois and Connecticut, VAT
  in Greece), and whether they apply to the service fee. No tax is charged today.
- Tips guests give captains directly: what captains report for payroll.
- When revenue counts (today: the month the trip sails), and what the QuickBooks export
  needs.
- 1099s: Stripe can file them for owners on direct deposit. Owners paid by Zelle need a
  W-9, which the app doesn't collect.

---

## 16. The cutover

How production moves to the new app: **one night, one release.** SCHEMA section 13 has
the same steps with the reasons and what each guard checks. Rewritten 2026-12-13 from the
go-live plan and the 17 holes three reviewers found in it.

**Why one release.** The old plan had two: move the data, run a week, then drop the old
tables. That can't work any more. The app needs the database at 0107, and the migrations
run in order, so there is no way to 0107 that doesn't pass 0088, the drop. The week of
"old tables still there to compare" is now two Neon branches kept from the night:
`pre-rebuild-<date>` (the way back) and `at-0087-<date>` (every old table and the
rebuild's log, to look things up in).

**Words used below**
- `<prod host>`: the host of the production database, typed by hand. The scripts that
  write to production (the migration runner, the figures, the pre-drop fix, the super
  admin script and `after-rebuild.ts`) never print it in a refusal: typing it is the
  confirmation. A script that has already reached production says which host it is on
  (step 1's dry run, `--report`, `--checks`), which is how you check what you typed.
- `<date>`: the night's date, like `20270112`.
- "The folder" is `/Users/aidan/kos-app`, the only copy of the code since 2026-12-16. It
  sits on branch `dev`. The night's step 1 switches it to `main`, and every
  production command runs from there: the scripts refuse production from any other branch.
- "The dev copy" (also "the dev base") is the Neon branch `redesign-base`: a frozen copy
  of the development data from before the rebuild (at 0083, 5 trips). `npm run
  db:rehearse` copies it unless `--parent` names another branch. It is not the `dev`
  database, which is already rebuilt: a rehearsal with `--parent dev` makes its copy,
  refuses it ("The branch already has migrations from 84 on") and deletes the copy
  again; only `--keep` would leave it.
- "Dark": the site shows "back shortly" and refuses everything else.
- Every Neon command ends with `--project-id plain-base-30929906`.

### 16.1 Where this stands (2026-12-18)

_The switch-over ran on 2026-12-22 (16.8). What follows is the plan as it stood before it.
Its one-time scripts (`npm run db:rehearse`, the two fixes, `after-rebuild.ts`,
`cutover-stripe.ts`, the check files) were removed afterwards; they are in git history up
to `4c18893d`._

**Done**
- The whole chain rehearses in one command and passes on the dev copy
  (`npm run db:rehearse -- --inactive-logins=deactivate`, about 50 seconds of steps for
  5 trips; without the flag it stops at the pre-drop fix, which asks for it): through 0087, the
  report, the counts, `after-rebuild.ts` without Stripe, the pre-drop fix, 0088 to 0107,
  the figures, and the lists of who the first scheduled runs would write to.
- `after-rebuild.ts` exits 0 at 0087. `set-super-admin.ts` has a production mode.
- The pre-drop fix (`npm run db:pre-drop-fix`) exports every value before it clears it.
  It has no default database: a run must name one (`--url-env <NAME>`, or `--prod`).
- **Every script that writes to production asks for the same three things:** its
  production flag, the host typed back in `--confirm-prod=<prod host>`, and
  `main` checked out. That now includes `after-rebuild.ts --live`. Each also
  refuses any other run when `PROD_DATABASE_URL` is missing from `.env.local`, because
  then it can't tell whether it's pointed at production (`database/scripts/target.rules.ts`).
- **The runner won't drop the old tables on production by accident.** A production run
  that would apply 0088 is refused unless `--include-drop` is passed, whether or not
  `--through` is given. So step 8 with `--through` forgotten applies nothing.
- Production's two newer commits are merged into `dev`.
- **2026-12-17: the live site got a security update** (`da212901` on `main`,
  deployed): Next.js 16.3.8 to 16.4.6, and `deprecated: { looseRouteMatching: true }` in
  the old app's `next.config.ts`. From 16.4 on, the build refuses the old app's leftover
  sign-in routes under `/bookings/[boatId]/@auth` without that line, so keep it in any
  further commit to the old app (the maintenance switch of 16.2 included). `dev`
  records the commit with an `ours` merge (`41224a04`) and takes none of it: the new app
  runs 16.5.2 and builds without the line. `main` still fast-forwards to
  `dev`.
- **A production build on this Mac counts as production** unless `VERCEL_ENV=preview`
  is set, because off Vercel `NODE_ENV` decides: it picks the live Stripe keys, sends
  real email and texts, and a Resend sync run from it pushes trial contacts into the live
  Resend lists. Set it for
  every local `next build` and `next start`, in either app.
- **2026-12-18: the maintenance switch is built in both apps, and the old app's is on
  the live site, switched off.** The old app's is commit `e0f512b9`, pushed to
  `main` that evening after both were tried on Vercel (next bullet). 24
  read-only requests to the live site (pages, redirects to sign-in, refusals for
  strangers) answered the same before and after. `dev` records the commit with an
  `ours` merge (`6376a966`, takes none of its files), so `main` still
  fast-forwards to `dev`. The new app's is `68309ae8` on `dev`. Each was run
  on this Mac switched off, switched on, and with the webhooks paused; 16.2, "As
  built", has what each answers.
- **2026-12-18: both switches were tried on Vercel, switched on.** The new app's on the
  `dev` preview, the old app's on a throwaway branch built from that commit
  with Preview settings of its own (the old development database, Stripe test keys);
  that branch, its settings and its builds are deleted.
  With `MAINTENANCE=1` each answered 503 for the home, search, sign-in and admin pages,
  a sign-in, a Google sign-in start, every cron path, an upload, the inbound email path
  and the Resend webhook; the new app also for the phone app's `/api/v1/me` and the
  Twilio webhook, the old app also for `/api/stripe/verify`, the admin API and the two
  boat routes. An unsigned POST to the Stripe webhook still reached its handler (400),
  and `robots.txt` and the sitemap were served. With `MAINTENANCE_WEBHOOKS=1` as well,
  the Stripe webhook answered 503. With both set to `0`, each served its pages again.
  Not tried: a real Stripe event arriving while dark, and the switch on a production
  deployment.
- **2026-12-18: GitHub's default branch is `dev`, and `main` has a protection rule** (a
  pull request with one approval). Aidan set both. Vercel's production branch is a
  setting of its own (`main`). The rule leaves "Do not allow bypassing the above
  settings" unticked, so the night's pushes still go through as Aidan: a direct push
  from this Mac was accepted that evening (the switch's deploy). Anyone else needs a pull
  request and Aidan's approval.
- **2026-12-18: the branches got their lasting names.** `clean-branch` is now `main` (the
  live site) and `redesign` is now `dev` (the shared work branch behind
  dev.kosyachts.com). This document says `main` and `dev` throughout, also in entries
  dated before the rename; commit messages from before it use the old names.
  - GitHub: Aidan renamed both. GitHub moved the default-branch flag and the protection
    rule with them, and redirects the old names.
  - Vercel: the production branch is `main`; dev.kosyachts.com and the eight Preview
    settings of the dev site are tied to `dev`. No production build was made: the live
    deployment is the one from `e0f512b9`, as before. Vercel takes a production branch
    name only once the branch exists on GitHub, so the order was GitHub first. For
    those minutes the project had an Ignored Build Step that skipped every build except
    Production's and the dev branch's, in case the rename started a preview of the old
    code on production's settings. GitHub's rename started no build at all, and the
    step is removed again.
  - Neon: the trial database branch `redesign` is now `dev` too, so "`dev`" means the
    branch, its site and its database. `redesign-base` and `redesign-pre-final-0087`
    keep their names. `redesign-base` is what a rehearsal copies when no `--parent` is
    given (SCHEMA section 11), and it is what "the dev copy" means in these documents:
    never a new copy of `dev` as it is today. 16.7 says when both can go.
  - The code: `PROD_BRANCH` in `database/scripts/target.rules.ts` (the scripts that
    change production run from `main` only), the guard in `vercel.json` and the trigger
    in `.github/workflows/checks.yml`.
  - Each machine: `git fetch origin --prune`, `git branch -m redesign dev`, `git branch
    -m clean-branch main`, then `git branch -u origin/dev dev` and `git branch -u
    origin/main main`, and last `git remote set-head origin dev` (the prune deletes the
    old branch that `origin/HEAD` pointed at). A fresh clone needs none of it.
- **2026-12-18 (evening): a restart of the live build was tried after the rename.** The
  current production deployment, which Vercel made when the branch was still called
  `clean-branch`, was redeployed twice with no code change. Each took about 80 seconds
  and kosyachts.com moved to the new build by itself. So step 2 and step 4 of the night,
  and stage 1 of going back, can redeploy that build.
- **2026-12-18 (evening): the database passwords were changed.** Production's password
  was reset, Vercel's `DATABASE_URL` was updated, and the live site was redeployed on
  it; the home page, search, a boat page, sign-in and a live availability lookup were
  checked afterwards. The trial database (`dev`) got a new password the same evening,
  with the dev site's setting and the local settings file.
- **2026-12-18: the dev site takes Stripe's test events.** Stripe's test mode has a
  webhook endpoint for `https://dev.kosyachts.com/api/webhook/stripe` with the eleven
  platform events of BACKLOG section 1, and its signing secret is the Preview
  `STRIPE_WEBHOOK_SECRET` of branch `dev`. Vercel's sign-in answers Stripe 401, so
  the endpoint's address carries the project's automation bypass key
  (`?x-vercel-protection-bypass=…`, Vercel's own way for webhooks); Aidan agreed to
  that. Whoever can read the Stripe account's test-mode webhooks can read the key. To
  undo: delete the endpoint in Stripe and regenerate the key in Vercel (Settings,
  Deployment Protection); a regenerated key has to go into the endpoint's address too.
  Proved with a test-mode checkout made and expired through Stripe's API: the event was
  in `stripe_event` on the trial database within seconds, processed, no error. Three
  things to know:
  - A paid checkout went through it the same evening: Aidan's Instant Book on the dev
    site, paid in Stripe's test mode through Link. Stripe shows the checkout complete
    and the payment succeeded; the dev site processed `checkout.session.completed`
    within two seconds; the trip is RESERVED and no longer hidden, and its payment is
    SUCCEEDED with the intent and the charge saved. Stripe's fee is not on the payment
    yet: the `stripe-reconcile` job fills it in, and Vercel runs scheduled jobs only on
    production.
  - Three more cases of 16.3 step 10 were clicked through the same night, on this Mac
    and not on Vercel: a production build of `dev` with `VERCEL_ENV=preview`, on a
    throwaway Neon branch of the trial data, with Stripe's test card. Stripe's real test
    events were read from Stripe and handed to the local server signed with a throwaway
    secret, so no Stripe CLI was needed. All three passed:
    - **A request, the quote, the deposit, the balance, the owner's yes, a captain.**
      The test guest asked for a request-to-book boat; a super admin sent the quote;
      the guest paid the deposit and came back, and the return page recorded it (trip
      RESERVED). After the balance, the owner's yes (recorded by phone) and a captain,
      the trip was CONFIRMED.
    - **A guest who never comes back.** The balance was paid with the local server
      stopped, so the return failed and the payment stayed PENDING. Stripe's
      `checkout.session.completed` alone made it SUCCEEDED, and the guest's page said
      paid in full. The deposit's event, arriving after the return page had already
      recorded it, changed nothing: one payment row, no double.
    - **Cancel and refund as a super admin.** Everything was refunded: the trip went to
      CANCELLED, Stripe shows two succeeded refunds, and the two `refund` rows were
      SUCCEEDED with Stripe's ids before any event arrived. `charge.refunded`,
      `refund.created` and `refund.updated`, delivered afterwards, changed nothing and
      made no duplicates.
    - Nine emails about the trip went to the test inbox and the one text was skipped
      (`not_production`): nothing reached a real person.
    - Not covered: the owner's yes through the owner portal (that boat's owner account
      has no login), a partial refund, a declined card, and direct deposit end to end,
      which goes through Stripe's bank form and is Aidan's or Luke's to do. None of the
      three ran on Vercel.
    - The dev site's test endpoint was switched off for the run and back on after it, so
      the trial data got no alerts about checkouts it did not know. The copy, the build
      and the Stripe test customer were removed; the test payments and refunds stay in
      Stripe's test mode, which keeps them.
    - The trial's Settings hold a 25% deposit (changed on 2026-11-03), so the deposit
      charged was 25%. The built-in default is 50%.
  - The endpoint was remade later that night pinned to `2025-08-27.basil`, the version
    the live endpoint is pinned to (16.3 step 12), so the dev site gets events in the
    shape the live site will. Stripe can't change an endpoint's version, so it is a new
    endpoint with a new signing secret (stored the same way); the first one, which sent
    the account's default `2025-01-27.acacia`, is deleted. Two unpaid one-dollar
    checkouts, made and expired through Stripe's API, were recorded by the dev site with
    no error. The paid Instant Book and the three cases on this Mac ran on the older
    shape: a paid booking and a refund on the dev site in the live shape are still to do.
  - Branch `dev` now has `STRIPE_PAYMENT_METHOD_CONFIGURATION` too: a test-mode
    configuration with card, Apple Pay, Google Pay and US bank debit on, and Affirm,
    Klarna, Afterpay, Cash App Pay, Amazon Pay and Zip off. Stripe listed
    `card, klarna, link` for a checkout without it and `card, us_bank_account` with it
    (Apple Pay and Google Pay ride on card). Link is off in it, so the dev site's
    checkout no longer offers to save the card with Link. US bank debit was switched
    off in it on 2026-12-26, with the live one.
  - Test mode also had an endpoint from September 2025 for
    `https://www.kosyachts.com/api/webhook/stripe`, removed the same evening on Aidan's
    yes. The live site accepts a test event (it tries both modes' secrets), logs it in
    its own `stripe_event` as ignored and answers 200, in the old app and the new, so
    every test payment left an "ignored" row on production. The dev site's endpoint is
    now the only one in test mode. The removed one was pinned to API version
    `2025-08-27.basil` and still listed five `payment_intent.*` events the app doesn't
    use; the live endpoint was probably made the same way.
- **2026-12-18: `after-rebuild.ts` wrote for the first time**, in Stripe test mode on a
  kept rehearsal of the dev copy (16.3 step 6): "Filled 2." on the first run (the
  charge, fee and method of two payments), "Filled 0." on the second, then "All
  current." The dispute update has still never run: the dev copy has no disputes.
- **2026-12-18: the way back was practised on a copy of the dev base** (16.4 step 4
  with `redesign-base` as the parent). With a second child in place the restore took
  under a second, and the same connection string reached the old data again ("Last
  applied: 0083_owner-payout-history", "nothing to apply"). **After a restore, the
  restored branch is a child of the point it was restored from**, and the `-failed`
  branch is that point's parent. So after a real way back, `pre-rebuild-<date>` can't be
  deleted while production hangs off it. The practice copies were deleted in this
  order: the restored branch, the at-0087 child, the point, the `-failed` branch.
- **The GitHub repo:** decided 2026-12-17. It stays public and `dev` is pushed, so
  the internal docs are public. Every commit is scanned for secrets before a push.
- **Bank debit at launch:** decided 2026-12-18: on (16.3 step 12). **Switched off on
  2026-12-26** (Aidan), live and test: BACKLOG section 3.

**The rehearsal on a copy of production (2026-12-18)**

Aidan said yes in the session. Six passes, each on its own throwaway copy, every copy
deleted the same day. The outputs are in `~/kos-cutover-exports/` on Aidan's Mac
(`rehearsal-20261218.txt` and `…b.txt` to `…f.txt`, and three small files of totals). **The
numbers are there and not here: this repo is public.**
- Production is at 0080, as expected. It is small: tens of bookings and payments, a few
  hundred logins. 0081 to 0087 (the rebuild group and the three files before it) took about 11 seconds, 0088 to 0107
  about 8, the whole chain under 30.
- **Pass 1 stopped inside 0087, at its own check "V4 money received differs".** One
  received Stripe Checkout payment from August 2026 belongs to a booking that no longer
  exists (the old app let a booking be deleted and left its payment). Nothing else in
  the database mentions that booking, so the rebuild has no trip to put the payment on.
  Every other received payment carried to the cent. **Until this is settled the night
  cannot start: 0087 refuses.** Settled the same day: see pass 6.
- **Pass 2**, with that payment set aside on the copy, **stopped at 0088**: three logins
  hold a Stripe customer id that no customer row has. They are guests who signed up and
  never booked, so there is no customer to put the id on. The pre-drop fix now exports
  and clears these as it does for 0100 and 0102 (16.5 needs no new step).
- **Pass 3**, with both stood in for on the copy, **passed from start to end**: money
  per sail month the same before and after in every month, figures "All current.",
  both "pull back" lists "(none)", no boat with a passed insurance date, no owner
  statement due, and no guest email due on the first tick as things stood that day.
- **Pass 4**, on a fresh copy with only the payment set aside and the extended pre-drop
  fix (`user.stripe_customer_id 3` in its tally, 25 values exported), **passed from
  start to end** as well. So the August payment is the one thing between production's
  data and a clean rehearsal.
- **Aidan's decision (2026-12-18): that payment was cancelled or a test.** So its record
  is saved to a file and removed before the rebuild, by a script and not by hand: the
  pre-rebuild fix (`npm run db:pre-rebuild-fix`, SCHEMA §11), step 7b of the night. It
  removes only payments whose booking is gone, needs `--orphan-payments=remove` said to
  it, and refuses outright if a refund or an owner payout hangs on such a payment.
- **Pass 5**, on an untouched copy without that choice, **refused at its first step**
  as it should, naming one received payment, and changed nothing.
- **Pass 6**, on an untouched copy with `--orphan-payments=remove` and nothing stood in
  for, **passed from start to end**: one payment exported and removed, three Stripe ids
  exported and cleared, 0080 to 0107, figures "All current.", and the money-per-month
  table the same as pass 3's to the byte. **Production's data, as it stood that day,
  converts with the night's own commands and no hand edits.**
- For the read-through (16.4 step 2), pass 3's output has: the boats that leave the
  site for having no region and the open trips without one (both lists are long enough
  to need Luke), the leads the first daily run would close, and the guests with an open
  quote who can't sign in on their own.
- Not done yet: the read-through with Luke, the click-through on a kept copy (16.4
  step 3), and the way back on a copy of production (16.4 step 4; it has run on a dev
  copy).

**The rebuilt app on a Vercel preview (2026-12-18)**
- The `dev` branch builds as a Vercel preview on every push, on the **trial
  database**. Its address is **`https://dev.kosyachts.com`**: the shared dev site for
  Aidan and Luke (Aidan, 2026-12-18). The domain is on the Vercel project, tied to the
  `dev` branch. Its DNS record is a CNAME `dev` where kosyachts.com's DNS is kept (Google
  Domains, now Squarespace), to the same target `www` has. Without that record the
  address doesn't resolve.
- It sits behind Vercel Authentication: only someone signed in to the Vercel team sees
  it. The team has an owner and one view-only member.
- The build's other address, `https://kos-yachts-git-dev-kos-team.vercel.app`,
  shows the pages too, but signing in works only at the app's own address
  (`NEXT_PUBLIC_BASE_URL`, which is dev.kosyachts.com).
- The branch has its own Preview settings on the Vercel project (`vercel env ls preview
  dev`): `DATABASE_URL` (the trial database), `AUTH_SECRET`, `STRIPE_SECRET_KEY`
  and `STRIPE_WEBHOOK_SECRET` (test), `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_URL_ENDPOINT` and
  `NEXT_PUBLIC_BASE_URL` (`https://dev.kosyachts.com`). Everything else it reads from the
  project's shared Preview values.
- **Those shared Preview values are production's**: `DATABASE_URL`, the auth secret and
  the rest are one entry each for Production, Preview and Development. So **any other
  branch pushed to GitHub builds as a preview on the production database** unless it is
  given its own settings first, as `dev` was. Don't push another branch of the
  rebuilt code without them.
- **The guard (2026-12-18).** `vercel.json` on `dev` tells Vercel to build only
  `dev` and `main` (`git.deploymentEnabled`: every branch off, those two
  on). A branch cut from `dev` carries that file, so pushing it builds nothing.
  Proved with two throwaway branches that held only a `vercel.json`: the one with the
  guard got no build, the one without was built. Two limits. A branch cut from the old
  code (`main`) has no guard and still builds on the
  production settings. And if the production branch is ever renamed, its new name goes
  in that list first, or pushes to it stop deploying (done for the rename of
  2026-12-18: the list says `dev` and `main`).
- A preview is not production (`VERCEL_ENV` is `preview`): Stripe is on test keys, every
  email goes to the test inbox, texts are off, and Vercel runs no scheduled job on it.
  Since 2026-12-18 Stripe's test mode has a webhook endpoint for it (Done, above), so a
  test payment made there is recorded.
- Checked: the build log (commit `4a0f8e8b`, Next.js 16.5.2, 101 static pages, no
  errors), and through the Vercel tool's own access (`vercel curl`, which made one
  bypass key on the project with Aidan's yes): home, search, sign-in and sign-up answer
  200, the boats API serves the trial's 20 boats, and admin, owner and profile send a
  stranger to sign in. Not checked in that pass: signing in, and anything behind it.
  Aidan's paid Instant Book on the dev site (Done, above) was made signed in there.

**Not built yet**
- **Nothing pauses one scheduled job.** So the hour of the promote is the only control
  over the first guest emails (16.5 step 19), and owner statements go out by themselves
  on the 1st to the 3rd.
- **KOSi's lead intake.** It reads the old site's "New inquiry" email. The new app words
  that email differently ("New lead: …", "Guest" where the old one says "Customer"), so
  KOSi stops getting leads at the promote, with no error. Not planned for yet (16.3).
- **An export for what 0094 drops** (old address fields on logins, a few boat fields).
  The rehearsal counts them ("The checks at 0087", first list). **To decide at the
  read-through of the rehearsal on a copy of production (16.4, "What to read"), and to
  write here:** wanted or not. If any value is wanted, its column is added to the
  pre-drop fix's list (`pre-drop-fix.rules.ts`) before the night, so it is exported like
  the rest. If not, the only copy is the `at-0087` branch, for as long as that is kept.
- `npm run db:rehearse -- --fixtures` fails at its own check. It doesn't block the
  night (the plain rehearsal passes), but the fixture cases aren't guarding 0087 until
  it's fixed (BACKLOG, Waiting on Aidan).

**Not decided**
- **The night** (16.5 has the rules for picking it).
- **Luke's money rules.** Built: a flat 3.99% service fee on every trip, 50% deposit,
  balance due 7 days before, a quote holds the date 48 hours. Production today: 3.99% +
  $0.99 on cards only. Luke's written answers: no fee, 25%, no hold. These are Settings
  values, not code, but the terms and cancellation pages must say the same.
- **List your boat:** ship the restyle (committed as work in progress, `ff02cec6`) after
  one signed-in click-through, or revert that commit.
- **The one login that isn't ACTIVE:** deactivate it or activate it (the pre-drop fix
  refuses without the choice).
- **KOSi:** keep the old email wording in the new app, change KOSi's search, or switch
  its intake off on the day. Luke's call.
- **Owner statements:** whether owners should get one on the 1st built from migrated
  rows (16.4).

**Never done by anyone**
- Production's data was read for the first time on 2026-12-18 (the rehearsal above).
  Nobody has yet read the report and the lists through with Luke (16.4 step 2).
- The new code has never run as a production deployment on Vercel, only as the `dev`
  preview (above).
- `after-rebuild.ts --live` has never met live Stripe data. Its first real run is the
  night. It only fills gaps and is safe to repeat.
- **`after-rebuild.ts` has never re-synced a dispute.** Every rehearsal runs it with
  `--no-stripe`, which stops before any change. Its payment update ran once, in Stripe
  test mode on the dev copy (Done, 2026-12-18). Its dispute update has not: no copy so
  far holds a dispute.
- The rehearsal has passed on the dev copy (5 trips, no disputes; saved output
  `go-live-audit-2026-12-09/rehearsal-2026-12-13.txt`, in a folder git ignores because
  the output names people) and, on 2026-12-18, on a copy of production with two
  stand-in fixes, and then on an untouched copy with the night's own two fixes (pass
  6). The night's step 7 runs it once more, on that night's data.
- `neon branches restore` has run once, on a copy of the dev base (Done, 2026-12-18),
  and never on a copy of production.
- Nobody has walked a paid booking and a refund on the dev site with Stripe's events in
  the shape the live site will get. One paid Instant Book went through it on the older
  shape (Done, 2026-12-18). Nobody has done it with a live payment, and direct deposit
  end to end has never been walked.

### 16.2 The maintenance switch (built 2026-12-18)

Two environment variables, read by the app. Each flip is a change in Vercel plus a
redeploy, because **a deployment keeps the variables it was built with.** It is built
twice: once in the old app (below), which the night goes dark with, and once in the new
app (end of this section), which is the only way to pause after the promote.

- `MAINTENANCE=1`: **deny by default.** Every request gets the "back shortly" page with
  status 503, except static files and the Stripe webhook. That must include the routes
  the old app's proxy never sees, so the check goes inside those route handlers:
  - `/api/auth/*` (sign-in and sign-up write to the database)
  - `/api/inbound-email` and `/api/webhook/resend` (answer 5xx, so Resend sends again
    later; a 200 would lose a marketplace lead)
  - `/api/cron/*`, `/api/upload`, `/api/admin/*`, `/api/stripe/verify`, server actions
    and checkout starts
- `MAINTENANCE_WEBHOOKS=1`: `/api/webhook/stripe` answers 503 too. Stripe keeps trying
  for up to 3 days.
- The Stripe webhook stays open under `MAINTENANCE=1` alone, on purpose: payments
  already in flight must land before the data moves.
- Test it switched on, on a preview: a sign-in, a Google sign-in, an upload, a cron
  path, the inbound email path and both webhooks. Then deploy it to production switched
  off.
- Then merge `main` into `dev` again, so the two branches still
  fast-forward. **The merge does not give the new app the switch.** The old app's routes
  it was put in don't exist there (`/api/cron/owner-payouts` and the other cron files,
  `/api/stripe/verify`, `/api/admin/users`), and the Stripe webhook and the auth route
  were rewritten, so those edits conflict or vanish.

**The same switch in the new app (built on `dev` on 2026-12-18, `68309ae8`).** Same two
variables, same rule (deny by default, 503, the Stripe webhook open until
`MAINTENANCE_WEBHOOKS=1`). The new app's proxy also skips `api/webhook` and `api/auth`,
so the check goes inside its own handlers:
- `/api/auth/*`
- `/api/cron/[job]` (one file for all five jobs)
- `/api/webhook/stripe` (only with `MAINTENANCE_WEBHOOKS=1`), `/api/webhook/resend` and
  `/api/webhook/twilio`, its `/status` included (5xx: Stripe and Resend send again. Twilio
  does only when the number's webhook address ends in `#rc=2&rp=all`)
- `/api/inbound-email`, `/api/upload`, `/api/chat/*`, `/api/v1/*` (the phone app),
  `/api/admin/*`, `/api/brokers/search`, `/api/stripe/portal`, server actions and
  checkout starts
- Test it switched on in the preview of 16.3 step 4, with the same list: a sign-in, a
  cron path, an upload, the inbound email path, the phone app's `/api/v1/me`, and all
  three webhooks. Then leave it switched off.

**As built (2026-12-18).** In both apps the proxy sees more than the lists above
assume: everything except `/api/auth/*`, `/api/webhook/*`,
`/api/boats/[id]/availability`, `/api/boats/[id]/calendar` and the static files. So the
proxy itself refuses the crons, the inbound email, uploads, the admin API, the phone
app's API and server actions, and only the routes it skips carry their own check: in
the old app the auth route, the Resend and Stripe webhooks and the two boat routes; in
the new app the same plus the Twilio webhook. The new app's `proxy.test.ts` fails when
a page or route is neither seen by the proxy nor checking for itself.
- `MAINTENANCE_WEBHOOKS=1` works by itself in both apps: the site stays open and only
  the Stripe webhook answers 503. **Unset it after the night**, or live payments are
  taken and not recorded until someone does.
- Only the value `1` switches either variable on. Both are read on every request, so a
  build made without them obeys them when it is started with them.
- On Vercel (2026-12-18, previews of both apps): set the variable, redeploy the latest
  build, and the new build has the new value; the new app took one to two minutes each
  time. Switching off is setting it to `0`, or removing it, and one more redeploy.
  Vercel's command-line tool won't remove a variable without the account owner's
  approval, so `0` is the quick way and the dashboard is the other.
- Still served while dark: `/_next/static`, `/_next/image`, the files in `public/`, the
  icons, `robots.txt` and `sitemap.xml`. A new top-level folder in `public/` has to be
  added to the list in `shared/lib/maintenance.ts`.
- A method a skipped route doesn't have answers 405, not 503. So check the Resend and
  Twilio webhooks with a POST, never a GET.
- A guest who pays on Stripe's page during the window lands on "back shortly"; the
  webhook records the payment. Someone coming back from Google sign-in mid-flow sees
  the JSON answer, not the page.
- The new app's JSON answer carries `"code": "MAINTENANCE"`, for the phone app.
- Requests already running when the switch flips finish (a cron run can take 5
  minutes). Vercel does not run a refused cron again later.
- Twilio doesn't try a text again by itself after a 503 (checked 2026-12-24): its webhook
  address needs `#rc=2&rp=all` at the end.

### 16.3 Before (days ahead)

In order. C is the coding agent, A is Aidan, L is Luke.

1. **A: one call.** List your boat (ship or revert). The other two are made: the repo
   stays public (decided 2026-12-17) and the database passwords were changed on
   2026-12-18 (both in 16.1).
2. **C, on A's go-ahead: commit everything on `dev`**, by explicit path, untracked
   files included. Done: `dev` is committed and pushed (16.1).
3. **C builds the maintenance switch on `main`; A deploys it switched off.**
   Then C merges `main` into `dev`, **builds the switch again in the new
   app's own handlers** (16.2: the merge doesn't carry it), and runs the full gate:
   typecheck, lint, `npm test`, `npm run build`, and `npm run test:db` on a throwaway
   branch. Done on 2026-12-18 (16.1): the switch is built in both apps, and the old
   app's is on the live site, switched off.
4. **A: the new code's first run on Vercel.** Done on 2026-12-18 as the dev site (16.1,
   "The rebuilt app on a Vercel preview"): branch `dev` has its own Preview settings,
   with the trial database and `NEXT_PUBLIC_BASE_URL` `https://dev.kosyachts.com`. Don't
   change them, and never edit the shared Preview values: they are production's (16.1).
   A paid test booking and both maintenance variables were tried there. Still to do:
   call one cron with the secret, and check in Vercel that Fluid compute is on and that
   Production's `DATABASE_URL` is the `-pooler` host: the new app keeps a pool of
   connections, the old one didn't.
5. **C: small fixes before launch**, where they aren't in already. Hide the KOS Club
   credit lines (every migrated guest would see credit "ready to use"): done 2026-12-22,
   `SHOW_CREDIT` off in `features/profile/loyalty.ts` (CLUB.md). The 15-minute
   time picker production has. The "Reserved for 9:59" badge, which holds nothing. If
   decided: the old "New inquiry" wording for KOSi, and a guard on owner statements.
6. **A, with C driving: let `after-rebuild.ts` write once, in test mode.** It asks
   Stripe (test keys), so it needs Aidan's OK. On the dev copy, which has test-mode
   payments, with the folder on `dev`:
   `npm run db:rehearse -- --keep --name after-rebuild-test --inactive-logins=deactivate`,
   then `export REHEARSAL_DATABASE_URL="$(neon connection-string after-rebuild-test --project-id plain-base-30929906)"`,
   then `npx tsx database/scripts/after-rebuild.ts --url-env REHEARSAL_DATABASE_URL`.
   Expect "After the rebuild (test, REHEARSAL_DATABASE_URL) on …", "Filled n." (above
   0 if Stripe's test mode still knows the dev copy's payments; "not found in Stripe"
   lines mean it doesn't, and then the updates still haven't run), and last "Trip figures: marked n trips behind." Run it a second time: "Filled
   0." Then `npm run db:figures -- --url-env REHEARSAL_DATABASE_URL` ("All current."),
   and delete the branch (`neon branches delete after-rebuild-test --project-id plain-base-30929906`).
   A database error here is a bug to fix before the night. Also run
   `npm run db:rehearse -- --fixtures --inactive-logins=deactivate` once its own check is
   fixed (16.1). Done on 2026-12-18 (16.1: "Filled 2.", then "Filled 0.", then "All
   current."), except the `--fixtures` run, which is still open.
7. **A, with C driving: rehearse on a copy of production** (16.4), until one pass is
   clean from start to end. Done on 2026-12-18 for the chain (16.1, pass 6). Still to do
   from 16.4: the click-through on a kept copy (its step 3) and the way back on a copy
   of production (its step 4). A new migration means running the chain again.
8. **A and L: read the rehearsal's report and lists** (16.4, "What to read").
9. **L: sign off the money rules.** C makes the terms and cancellation pages match and
   bumps `TERMS_VERSION`.
10. **A: the payment test pass**, on localhost, Stripe test mode, with the Stripe CLI
   forwarding events: Instant Book as a new guest; a request with the owner's yes,
   deposit, balance and captain; a payment where the guest never comes back to the site;
   Cancel and refund as a super admin; direct deposit end to end. Done on 2026-12-18
   (16.1) except direct deposit end to end: Instant Book on the dev site, the next three
   on this Mac.
11. **A: Vercel Production settings.** The production branch is `main`. Add
    `ADMIN_ALERT_EMAIL` (`STRIPE_PAYMENT_METHOD_CONFIGURATION` was added on 2026-12-18,
    step 12), and `RESEND_WEBHOOK_SECRET` and `RESEND_INBOUND_WEBHOOK_SECRET` if bounces
    and forwarded leads should work (both missing, below).
    `STRIPE_LIVE_CONNECT_WEBHOOK_SECRET` comes with the Connect endpoint the day before
    (step 15). Check `RESEND_FROM_EMAIL`, `CRON_SECRET` and `CALENDAR_FEED_SECRET` are
    set. Don't change the auth secret or
    `CALENDAR_FEED_SECRET`. Leave `ALLOW_REAL_EMAIL`, `ALLOW_REAL_SMS` and the two
    `NEON_REALTIME_*` unset.

    Checked on 2026-12-18, by name only; nothing was changed. Thirty settings reach
    Production.
    - Everything the app needs to start, sign people in, take a payment, send mail and
      texts and run its scheduled jobs is there: the database, the auth secret, the
      Google sign-in pair, `CRON_SECRET`, `CALENDAR_FEED_SECRET`, `RESEND_API_KEY`,
      `RESEND_FROM_EMAIL`, the Twilio four, ImageKit, the Google keys, and both pairs
      of Stripe key and webhook secret. The ones that must stay unset are unset, and so
      are the two maintenance switches.
    - Five were missing. None stops the night, and none could be filled in from this
      folder: each value comes out of Stripe's live mode or Resend, or is a choice.
      The second one was added later that night (step 12), which leaves four.
      - `ADMIN_ALERT_EMAIL`. Without it team alerts go to the company inbox, as the
        old app's do today. The old app reads the same name, so adding it also moves
        the live site's alerts from its next deploy.
      - `STRIPE_PAYMENT_METHOD_CONFIGURATION`. Without it Stripe offers the account's
        default ways to pay. Made in Stripe's live mode and set (step 12).
      - `STRIPE_LIVE_CONNECT_WEBHOOK_SECRET`. Without it the app can't check Stripe's
        Connect events, so an owner's direct-deposit status and a failed payout don't
        update. It comes with the Connect endpoint (step 12), which points at the same
        `/api/webhook/stripe`. The old app reads the same name and has no value
        either, so make the endpoint and set the secret together, close to the night.
      - `RESEND_WEBHOOK_SECRET`. Without it `/api/webhook/resend` refuses Resend's
        events, so bounces and unsubscribes of marketing email aren't recorded. The
        live site is in the same state today. When the endpoint is made in Resend, give
        it `contact.updated`, `contact.deleted`, `email.complained` and `email.bounced`
        (section 11, Marketing).
      - `RESEND_INBOUND_WEBHOOK_SECRET`. Without it `/api/inbound-email` refuses
        forwarded lead emails. The live site is in the same state today.
    - `BETTER_AUTH_SECRET`, `OWNER_LINK_SECRET`, `GUEST_REVIEW_URL`,
      `IMAGEKIT_PUBLIC_KEY` and `IMAGEKIT_URL_ENDPOINT` are not set
      and don't need to be: each falls back to a setting that is there, or is optional.
      Without `GUEST_REVIEW_URL` the thank-you email carries no review link.
    - Read by neither app (no code on `main` or `dev` names them), so they can go from
      Vercel at any time (BACKLOG, "names nothing reads"): `NEXT_PUBLIC_API_URL`,
      `STRIPE_PUBLISHABLE_KEY`, `STRIPE_LIVE_PUBLISHABLE_KEY`, `XAI_API_KEY`.
12. **A: Stripe, live mode.** The platform webhook's events and the Connect endpoint's
    (BACKLOG section 1 has both lists). The payment method configuration is made and the
    test-mode webhook that targeted the live site is deleted (both below).

    Read on 2026-12-18 with the live key, GET only; nothing was changed.
    - One endpoint, `https://www.kosyachts.com/api/webhook/stripe`, enabled, pinned to
      `2025-08-27.basil`. It sends the four `checkout.session.*` events and six
      `payment_intent.*`. It does not send the seven refund and dispute events, so a
      refund made in Stripe's dashboard or a dispute never reaches the site today.
      Neither app acts on `payment_intent.*`.
    - There is no Connect endpoint.
    - The account's own default configuration offers Affirm, Klarna, Cash App Pay,
      Amazon Pay and Link beside card and Apple Pay, and not Google Pay or US bank
      debit. The old app asks for card only, so this never showed. The new app takes
      what the configuration gives: without `STRIPE_PAYMENT_METHOD_CONFIGURATION` it
      would start offering Affirm and Klarna on the night.
    - The test-mode webhook that pointed at the live site is already deleted (16.1).

    When to do each:
    - **The payment method configuration and its Vercel setting: done on 2026-12-18.**
      Aidan: no Affirm, no Klarna. Stripe's live mode has "KOS site: card, Apple Pay,
      Google Pay, bank debit": those four on, and Stripe reports all four available;
      Affirm, Klarna, Afterpay, Cash App Pay, Amazon Pay, Zip, Link, Bancontact and EPS
      off. On 2026-12-26 US bank debit was switched off in it and in the test-mode one,
      and both were renamed "KOS site: card, Apple Pay, Google Pay". Read back from
      Stripe the same day: bank debit off in both, and a test-mode checkout made with the
      configuration offered card only.
      Its id is Production's `STRIPE_PAYMENT_METHOD_CONFIGURATION`, the only
      setting added. The account's default configuration is unchanged and the old app
      doesn't read the setting, so the live site and Payment Links are as they were
      until the new build.
    - **The Connect endpoint: the day before** (step 15), for
      `https://www.kosyachts.com/api/webhook/stripe` with BACKLOG's three events, and
      its secret into Production as `STRIPE_LIVE_CONNECT_WEBHOOK_SECRET`. The night's
      build picks the secret up. Until then the old app can't check those events;
      Stripe retries them for three days.
    - **The platform endpoint's events: on the night, after the promote** (step 21).
      Adding the refund and dispute events earlier would start code in the old app
      that has never run on the live site.
13. **A and L: both sign in once on the live site** with the email each will use. The
    super admin step needs the login to exist.
14. **L: tell the guests the lists name.** Guests with an open quote whose old link will
    now ask for a login (16.4). Decide KOSi.
15. **The day before.** With the folder on `dev`:
    `npx tsx database/scripts/cutover-stripe.ts --live --dry-run`. It changes nothing; it
    needs `PROD_DATABASE_URL` and `STRIPE_LIVE_SECRET_KEY` in the folder's `.env.local`
    and says which is missing. Read the list: on the night it switches off *every* active
    Payment Link in the Stripe account. Stripe, live mode: make the Connect endpoint for
    `https://www.kosyachts.com/api/webhook/stripe` with the three events of BACKLOG
    section 1, and put its signing secret into Vercel's Production settings as
    `STRIPE_LIVE_CONNECT_WEBHOOK_SECRET` (step 12). Check `git status` is clean: the night starts by
    switching branch, and git won't switch over uncommitted changes. Turn off Vercel's automatic assignment of the production domain, so a new
    build waits to be promoted. `mkdir -p ~/kos-cutover-exports`. A one-page list of
    known quirks for the team.
    Resend: make a webhook for `https://www.kosyachts.com/api/webhook/resend` with
    `contact.updated`, `contact.deleted`, `email.complained` and `email.bounced` (the app
    acts on the first three; a bounce is taken and changes nothing), and put its signing
    secret into Vercel's Production settings as `RESEND_WEBHOOK_SECRET`. Without both,
    an unsubscribe or a spam complaint made in Resend never reaches KOS, so a campaign
    could mail that person again. On 2026-12-22 the Resend account had no webhook at all,
    and `kosyachts.com` was verified for sending (marketing mail goes from
    `marketing@kosyachts.com`). The old app has the same route and the same check, and
    its live build was made without the secret, so it refuses the events until the
    night and Resend tries again; the night's build picks the secret up.

Not needed for launch: live chat (it needs Postgres 18 and a new Neon project; chat
works without it), moving boats to their real owners, sales tax, error monitoring.

### 16.4 The rehearsal on a copy of production

It reads production data, so every run needs Aidan's OK and Aidan there (the first was
on 2026-12-18, 16.1). The copies hold real customer data: delete each one the day it's
read. Run with the folder on `dev`. On 2026-12-18 the coding agent started step 1 without
that OK and the app's own safety check refused it before any copy was made: Aidan has to say
yes to it in the session, in so many words, or run the command himself.

**1. The chain, in one command.**

```
npm run db:rehearse -- --parent production --name prod-rehearsal-<date> --keep \
  --orphan-payments=remove --inactive-logins=deactivate \
  --fix-out ~/kos-cutover-exports/rehearsal-<date>
```

- It makes its own copy and writes only there. Production is only copied.
- Expect, in order, a heading for each step with its time: "The pre-rebuild fix" (it
  finds the one August payment whose booking is gone, exports it and removes it from
  the copy; without `--orphan-payments=remove` it refuses and the rehearsal fails
  there), "Migrations through 0087_rebuild-data", "The rebuild report", "The checks at 0087", "After the rebuild,
  without Stripe", "The pre-drop fix", "The migrations after the rebuild", "Trip
  figures: the fill", "Trip figures: the check" (ending "All current."), "The checks at
  the end". Last lines: "Kept branch …" and "Rehearsal passed."
- The "Last applied:" line under "Migrations through 0087_rebuild-data" says where
  production really is (0080 is expected).
- **If it says "Rehearsal FAILED."** the last heading is the step that stopped, and the
  lines above it say why. Nothing is half done on production: it was a copy. Write down
  the refusal and its fix, delete the copy
  (`neon branches delete prod-rehearsal-<date> --project-id plain-base-30929906`), fix,
  and run it again under a new name.
- If the pre-drop fix refuses for reviews, add `--delete-reviews`. If it stops on a
  cancelled campaign, an outside-the-app owner or a worked commission, that needs a
  decision first (SCHEMA section 11).
- Save the output outside git (`~/kos-cutover-exports`). **Treat it as customer data:**
  the report and the lists print real names, emails and phone numbers. Never paste it
  into a chat, an issue or a commit; the repo is public.

**2. What to read** (Aidan and Luke together).

| In the output | Who | The question |
|---|---|---|
| The time of "Migrations through 0087" | A | This sets the length of the night. On a copy of production on 2026-12-18 the files 0081 to 0087 took about 11 seconds (16.1). |
| Money per sail month, before and after | both | Every month, total and paid must match. Any difference stops the plan. |
| Trips per stage; trips that ended after 2026-10-21 | L | Later trips show as owing unless the old app holds their payments. Move the cutoff, or settle them by hand after? |
| `boat_deactivated_no_region` | L | These boats leave the site. Which get a region the same night? |
| The log rows about money (`history_*`, `refund_*`, `dispute_*`, `ops_paid_mismatch`) | A | Each is a guess. Check against Stripe. |
| Checks at 0087: what 0094 drops | A | Is any of it wanted? Write the answer in 16.1. If yes, it's added to the fix's export before the night. |
| Checks at 0087 and at the end: assignments and commissions | L | Which trips become Unassigned, which commissions 0095 cancels. |
| The pre-drop fix's counts, and its file in `--fix-out` | A | What is cleared on the night: old terms dates, captain details (emergency contacts if production has them). The file is the record; nothing is lost. |
| "Where the clock stands in each region" | A | Which regions have trips. That sets the promote window (16.5). |
| "First tick" lists (trip details, thank-you, balance) | both | **These guests get an email on the first run after 9:00 or 10:00 their time.** Is each one right to send? |
| "Daily run" lists (captains, insurance ending) | L | Same question, for 13:00 UTC. |
| "Daily run … close-stale-leads" | L | **The first daily run closes these open leads as "no answer"** (quiet 21 days, or their date passed). Is a lead Luke is still working among them? Touch it on the live site first (a note or a reply keeps it open). |
| "Hourly marketing sync" | A | How many customers' consent or unsubscribe is pushed to Resend at :30 after the promote. No email goes out. A number far from the size of the mailing list needs a look. |
| "Boats whose insurance date has passed" | L | **From the switch nobody can book or quote these boats.** Per boat: put in the right date, clear the date, or accept it's off sale. Fix the dates on the live site before the night. |
| "Owner statements" | L | These owners get a statement on the 1st. Read one (below). Send or not? |
| The two "Owner payouts, first run … pull back" lists | both | **Must say (none), or every row is understood.** The first payout run reverses these transfers in Stripe with nobody approving. |
| "Owners whose payout details wait" | L | Each needs approving after the switch before any owner is paid. |
| "Guests … who can't sign in on their own" | L | Old proposal links now ask for a login with the quote's email. These guests need a call, or an email put on their record. |

**3. Click through it and run the jobs once.** Point a local dev server at the copy. It
isn't a production deployment, so Stripe is on test keys, mail goes to the test inbox and
texts aren't sent:

```
export REHEARSAL_DATABASE_URL="$(neon connection-string prod-rehearsal-<date> --project-id plain-base-30929906)"
DATABASE_URL="$REHEARSAL_DATABASE_URL" npm run dev
```

- Look at the Dashboard, Trips, three real past trips, one owner, Financials, Money > To
  pay (nothing may read as released), and one owner's Earnings for last month (the
  statement's rows).
- In a second terminal, call `tick` and `daily` once each, with the `CRON_SECRET` from
  `.env.local`:
  `curl -H "Authorization: Bearer <CRON_SECRET>" http://localhost:3000/api/cron/tick`.
  **Never call `owner-payouts` or `marketing-sync` there.**
- Then run `npm run db:rehearse -- --checks REHEARSAL_DATABASE_URL` in a shell that has
  the variable. The first terminal is busy with the dev server, so either stop the
  server first (Ctrl-C) and run it there, or paste the `export` line into the second
  terminal. Its last list, "Messages
  made in the last 2 hours", is exactly who those two runs wrote to (`meant_for`), each
  one redirected. Compare it with the "First tick" and "Daily run" lists.
- Not tried by anyone yet in this form: if the dev server won't take the variable, stop
  and ask.

**4. Practise the way back, in the real shape.** The real restore overwrites a branch
from its own child while it has a second child. So:

```
neon branches create --name restore-practice-<date> --parent production --project-id plain-base-30929906
neon branches create --name restore-practice-point --parent restore-practice-<date> --project-id plain-base-30929906
export PRACTICE_URL="$(neon connection-string restore-practice-<date> --project-id plain-base-30929906)"
npm run db:pre-rebuild-fix -- --url-env PRACTICE_URL --orphan-payments=remove
npx tsx database/scripts/migrate.ts --url-env PRACTICE_URL --through 0087_rebuild-data
neon branches create --name restore-practice-at-0087 --parent restore-practice-<date> --project-id plain-base-30929906
neon branches restore restore-practice-<date> restore-practice-point --preserve-under-name restore-practice-failed --project-id plain-base-30929906
npx tsx database/scripts/migrate.ts --url-env PRACTICE_URL --through 0080_direct-deposit-since
```

- The pre-rebuild fix comes before the migration, as on the night (step 7b): without it
  0087 refuses an untouched copy of production (16.1, pass 1). Its export file lands in
  `~/kos-cutover-exports`: customer data.
- Expect the last command to print the same host as before, "Last applied:
  0080_direct-deposit-since" and "nothing to apply": the same address now reaches the
  old data again.
- Time the restore.
- If the restore refuses (Neon may not restore a branch that has children) or the last
  command shows 0087: the way back doesn't work as written. Stop the plan until another
  one is worked out and practised, such as pointing the old app at the `pre-rebuild`
  branch.

**5. Delete every copy** and check they're gone. Children first, because Neon refuses
to delete a branch that has children: `prod-rehearsal-<date>`,
`restore-practice-<date>`, `restore-practice-at-0087`, `restore-practice-point`, and
last `restore-practice-failed`. After the restore, `restore-practice-<date>` is a child
of the point and the `-failed` branch is the point's parent (16.1: this order worked on
2026-12-18). If a delete is still refused "because it has children", run
`neon branches list --project-id plain-base-30929906`, delete the children it shows
first, and try again. The list must show none of the five at the end.

### 16.5 The night

**Picking it**
- **Not the 1st to the 3rd of a month**, and know that owner statements go out on the
  next 1st whatever the night is.
- **The promote (step 19) happens between midnight and 9:00 local time in every region
  with trips.** The first scheduled run is within 15 minutes of the promote, and it
  emails guests whenever it's past 9:00 (trip details, balances) or 10:00 (thank-yous)
  where the trip is. Those hours are "not before", with no "not after": an evening
  promote sends them all at once. With Miami and Chicago that window is 1:00 to 9:00
  Eastern. With a trip in Greece it is 1:00 to 2:00 Eastern only.
- **Two clocks run after the promote:** the daily job at 13:00 UTC (8:00 Eastern in
  winter) and the owner payout run at 15:00 UTC (10:00 Eastern).
- So: go dark late evening Eastern, promote after 1:00, finish Luke's list before 8:00.
  Luke is free that morning.
- **Agree a give-up time beforehand** (say 5:00 Eastern). If the database isn't at 0107
  with step 16 read by then, go back (16.6) and try another night.

**The steps.** Run each in the folder; step 1 puts it on `main`, where it stays
all night. Don't skip a
"Expect". Save every output in `~/kos-cutover-exports`.

| # | Do | Expect | If not |
|---|---|---|---|
| 1 | `git status`, then `git fetch origin`, `git rev-parse origin/main` (write the commit down: it is the old app, and 16.6 stage 3 needs it), `git switch main`, `git merge --ff-only origin/main`, `git merge --ff-only dev`, `npm ci`. **Don't push.** Then `npx tsx database/scripts/cutover-stripe.ts --live --dry-run`. | A clean folder first, on `dev`. "Switched to branch 'main'", then "Already up to date." (the local `main` is level with GitHub's), then "Fast-forward". The dry run prints "Cutover (live, dry run); stripe_event on <the prod host>" and its lists: the folder can reach production and live Stripe, and nothing changed. | "Not possible to fast-forward": `origin/main` moved, or `dev` lacks the switch commit. "Refused: … is not set.": that key is missing from the folder's `.env.local`. Either way stop. If `git merge --ff-only dev` already ran (the dry run refused), put the local `main` back first: `git reset --hard origin/main`, as in 16.6 stage 1. Then `git switch dev` if the branch was switched. Nothing on GitHub, Vercel or the database has changed. |
| 2 | Vercel: set `MAINTENANCE=1` for Production. Redeploy the current production deployment. Promote it. | The site says "back shortly". Paste "Step 2's check" (below the table): every line says `503`, and the last line, the Stripe webhook, does **not** (it's still open; `400` is right). | A path still answers anything but 503: remove the variable, redeploy, stop. Nothing has changed. |
| 3 | `npx tsx database/scripts/cutover-stripe.ts --live` | Open checkouts expired, Payment Links deactivated, "Still open: 0 Checkout session(s), 0 Payment Link(s)", then "quiet. Now set MAINTENANCE_WEBHOOKS=1." | "Some sessions or links are still open": run it again. Waiting 30 minutes: maintenance isn't really on; go back to step 2. |
| 4 | Vercel: set `MAINTENANCE_WEBHOOKS=1`. Redeploy. Promote. Then `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://www.kosyachts.com/api/webhook/stripe` | `503`. **Don't go on until it is.** Note the time. | Anything else: the deployment isn't live yet, or the switch is wrong. Wait, check, don't go on. |
| 5 | Only if the rehearsal wrote down fixes for the old data beyond the one payment step 7b removes (none expected). First `neon branches create --name pre-fix-<date> --parent production --project-id plain-base-30929906`: it is the way back from the fix itself. Note the time. Then run the reviewed statements, one at a time, in the Neon console's SQL editor with the branch `production` selected (or `psql` with production's connection string). | `pre-fix-<date>` is listed. Each statement changes the number of rows the rehearsal wrote down. | A statement fails or changes another number of rows: stop and go back (16.6, stage 1). What the statements already changed stays unless production is restored from `pre-fix-<date>`. |
| 6 | `neon branches create --name pre-rebuild-<date> --parent production --project-id plain-base-30929906`. Note the time. **Keep it.** | The branch is listed. It is the only way back. | It can't be made: stop and go back (stage 1). |
| 7 | **Tonight's own rehearsal.** `npm run db:rehearse -- --parent pre-rebuild-<date> --name night-check-<date> --orphan-payments=remove --inactive-logins=<your choice>` (plus `--delete-reviews` if the rehearsal needed it). | Under its first heading, "The pre-rebuild fix": "1 payment row(s) pay for a booking that is gone", one SUCCEEDED row, "Exported 1 row(s)" and "Removed." (on the copy only). Then "Rehearsal passed." and "Deleted branch … The project no longer lists it." Money per month matches. The times are near the rehearsal's. **Read "The checks at the end" now:** they are tonight's lists. | "Rehearsal FAILED.": production hasn't been touched. Read the last heading. If the fix is a known, reviewed statement: (a) delete the branch from step 6, `neon branches delete pre-rebuild-<date> --project-id plain-base-30929906` (it is a copy from before the fix, so rehearsing on it again would fail the same way); (b) run the fix on production (step 5, with its `pre-fix-<date>` branch first if there isn't one yet); (c) make `pre-rebuild-<date>` again (step 6); (d) run this step again. Otherwise go back (stage 1) and try another night. If the last lines say a branch "was NOT deleted", delete it by hand before going on. |
| 7b | **The August payment whose booking is gone.** `npm run db:pre-rebuild-fix -- --prod --confirm-prod=<prod host> --orphan-payments=remove --dry-run`, read the counts, then the same without `--dry-run`. | Dry run: the same count and sum step 7 printed, then "Dry run: 1 row(s) would be exported and removed. Nothing changed." Real run: "Exported 1 row(s) to /Users/aidan/kos-cutover-exports/pre-rebuild-fix-….jsonl", then "Removed. Every payment row that is left pays for a booking that is there." Keep the file: with `pre-rebuild-<date>` it is the record of that payment. | More rows or another sum than step 7 printed: production changed after step 6, which it can't while dark. Stop and go back (stage 1). "Refused: … refund" or "… owner payout": money went back to a guest or out to an owner on such a payment, and that is a person's decision, not tonight's. Go back (stage 1). "Nothing to remove": it has already run; go on. |
| 8 | `npm run db:migrate:prod -- --confirm-prod=<prod host> --through 0087_rebuild-data` | "Last applied: 0080_direct-deposit-since", then "Done: … is at 0087_rebuild-data" and "Held back by --through: 20 files". | "Refused: This run would apply 0088_drop-legacy …": `--through 0087_rebuild-data` was left off; nothing was applied, run it again with it. "Failed in …": 0084 to 0087 undo themselves together. A lock timeout: run it again. Anything else, when step 7 passed on the same data: go back (stage 2). |
| 9 | `npm run db:rehearse -- --report PROD_DATABASE_URL`, then `npm run db:rehearse -- --checks PROD_DATABASE_URL` | The same as step 7 printed. Money per month, before and after, matches every month. Spot-check three trips. | **Any difference in the money: go back (stage 2).** |
| 10 | `npx tsx database/scripts/after-rebuild.ts --live --confirm-prod=<prod host>` | "After the rebuild (live) on …", "Disputes to re-sync: n", "Stripe payments: n", "Filled n.", "PENDING payments: n", and last "trip.figures_stale_at isn't here yet … nothing is stamped now." | "Refused: Pass --confirm-prod=…" or "Prod is changed from main only": it writes to production, so it asks what the runner asks; nothing ran. It stops on a Stripe error: run it again, it only fills gaps. If "Disputes to re-sync" isn't 0 and it keeps failing, don't pass step 13 until it works: 0088 drops the list it reads. A payment "whose amount isn't what the charge took" is for the morning, not a stop. |
| 11 | `neon branches create --name at-0087-<date> --parent production --project-id plain-base-30929906`. **Keep it.** | Listed. It holds every old table, the log, and the values step 12 clears. | Can't be made: wait and retry. Don't go on without it. |
| 12 | `npm run db:pre-drop-fix -- --prod --confirm-prod=<prod host> --inactive-logins=<your choice> --dry-run`, read the counts, then the same without `--dry-run`. | The counts step 7 printed. Then "Exported n values to /Users/aidan/kos-cutover-exports/pre-drop-fix-….jsonl" and "Cleared. The guards of 0088, 0100 and 0102 pass now." The file exists and isn't empty. Keep it with the company's records; never in git. | "Refused: …" and "Nothing was exported or cleared.": it names the flag or the decision it needs. "Nothing to clear": fine. |
| 13 | `npm run db:migrate:prod -- --confirm-prod=<prod host> --include-drop` | "Last applied: 0087_rebuild-data", "Applying 20 files", "Done: … is at 0107_booking_source". | "Refused: This run would apply 0088_drop-legacy …": `--include-drop` was left off. It is the runner asking whether steps 9 to 12 are done; if they are, run it again with the flag. "Failed in <file> … Rolled back <file>": that file didn't land, the ones before it did. A lock timeout: run the same command again. A refusal: it says what to fix; fix it and run the same command. Can't be fixed before the give-up time: go back (stage 2). |
| 14 | For Aidan, then Luke: `npx tsx database/scripts/set-super-admin.ts <email> --prod --confirm-prod=<prod host> --dry-run`, then without `--dry-run`. | "Login: <name> <email>. Roles: … -> admin,superadmin." At the end both under "Active super admins". | "No login has the email": that person never signed in on the old site. Use the other, and add them after the promote from Settings > Workspace members > Invite member. |
| 15 | `npm run db:rehearse -- --checks PROD_DATABASE_URL` | Both "Owner payouts, first run … pull back" lists say (none), or every row is one you understood in the rehearsal. Two super admins. The insurance list is what Luke agreed. (The balance list is empty here: production's figures aren't filled yet. Use step 7's.) | **A pull-back row nobody can explain: don't promote** until the trip boat's owner or owner pay is put right, or go back (stage 2). |
| 16 | Go or no-go, Aidan and Luke: steps 9, 10 and 15 read, the give-up time not passed, and both accept that signed-in pages on production are first seen after the promote (step 18 can't show them). | Yes from both. | No: go back (stage 2). This is the last cheap moment. |
| 17 | Vercel: **remove `MAINTENANCE` and `MAINTENANCE_WEBHOOKS`** from Production. **Redeploy nothing.** Repeat step 4's `curl`. | Still `503`, and the site still says "back shortly": the deployment that's serving keeps the values it was built with. | The site is open: something was redeployed without the variables, and the old code can't read the new database. **Don't redeploy** (a redeploy is a new build, and nobody knows whether the old code builds on the new database). In Vercel, find the deployment made at step 4 (it was built with both variables) and promote it again. Check the `503`. The variables stay removed; carry on. |
| 18 | `git push origin main`. Read Vercel's build log. Open the new deployment's own address: the home page, the search page, two boat pages, the FAQ. **Don't try to sign in there.** Then Vercel > Logs, filtered to `/api/cron`, and `npm run db:rehearse -- --checks PROD_DATABASE_URL`, last list. | The build passes and waits, not promoted. Real pages, real boats and prices. No cron request on the new deployment, and "Messages made in the last 2 hours" says (none): nothing runs before the promote. It's a production build on the production database: only look; don't submit a form. **Signed-in pages can't be seen here:** the sign-in server trusts only `kosyachts.com`, so on this address a sign-in answers "Invalid origin" and the emailed link points at the live (dark) site. They were seen on a copy in the rehearsal's click-through (16.4 step 3); on production they are first seen at step 22, after the promote. Agree at step 16 that this is accepted. | The build fails: stay dark, fix, push again; the database is fine. It shows "back shortly": the variables were still set when it was built. Check they're gone and redeploy **the new** deployment, never the old one. "Invalid origin" or a 403 on sign-in: expected on this address, not a fault. A cron request or a message before the promote: Vercel is running the schedule on an unpromoted build; don't wait here, go to step 19's clock check now. |
| 19 | Check the clock: `npm run db:rehearse -- --checks PROD_DATABASE_URL`, first list: `guest_mail_gate_closed` is true for every region. Then **promote the new build.** Repeat step 4's `curl`. | The site is live. The `curl` no longer says 503 (400 is right: it sent no signature). Stripe's held events arrive over minutes to hours; each is handled once. | A region is past 9:00: the guests on step 7's lists get their emails on the first run. If Luke hasn't accepted those lists, wait for the next window in maintenance, or go back. After the promote there is no going back (16.6). |
| 20 | `npm run db:figures -- --prod --confirm-prod=<prod host>`, then the same with `--check`. | "Compared n trips: wrote n …" then, from the second, "All current." | "Not current.": the lines above name the trips. Run it again; `--all` repairs. Tell Luke the Dashboard's numbers wait for this. |
| 21 | Stripe, live mode: on the endpoint for `https://www.kosyachts.com/api/webhook/stripe`, add the seven refund and dispute events and remove the six `payment_intent.*` (16.3 step 12). Twilio console: point the number's incoming-message webhook at `https://www.kosyachts.com/api/webhook/twilio` (POST). Vercel: five crons listed. Settings > Automations after 15 minutes. | The first `tick` ran, every step OK. | A failed step names itself. `expire-checkouts` and `trip-figures` matter most; read the error before the next run. |
| 22 | Checks: sign in by emailed code and by Google; one trip page; one owner page; the Dashboard; the home page form to your own address (the guest email and the team alert both arrive; KOSi as decided); Stripe > Webhooks shows 2xx on both endpoints; Resend > Webhooks shows no failures. | All of it. | Fix forward. If it has to be paused: the new app's own maintenance switch (16.2), provided it was built and tested in 16.3 step 4. |
| 23 | **Luke, before 8:00 Eastern:** approve each owner's payout details and release pay that's due (nobody is paid until then). Re-save one owner OK on each trip in "Trips stuck at Reserved". Give hidden boats a region. Then `npm run db:rehearse -- --checks PROD_DATABASE_URL` once more and read the balance list and the two pull-back lists again. | The pull-back lists still (none). | A row appears: fix that trip boat's owner or owner pay before 10:00 Eastern. |
| 24 | The next day: watch `daily` (13:00 UTC) and `owner-payouts` (15:00 UTC) in Settings > Automations, and the "Messages made in the last 2 hours" list. Decide whether to make one small real payment and refund it, so the first live payment isn't a customer's. | Each run OK; the messages are the ones the lists named. | |

**Step 2's check.** Paste it whole. Every line must say `503` except the last:

```
for p in / /api/auth/get-session /api/cron/owner-payouts /api/cron/calendar-sync \
  /api/cron/marketing-sync /api/stripe/verify /api/admin/users /api/upload \
  /api/inbound-email; do
  printf '%-30s GET  ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "https://www.kosyachts.com$p"
done
for p in /api/upload /api/admin/users /api/inbound-email /api/webhook/resend /api/auth/sign-in/email; do
  printf '%-30s POST ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' -X POST "https://www.kosyachts.com$p"
done
printf '%-30s POST ' /api/webhook/stripe; curl -s -o /dev/null -w '%{http_code}  (not 503: still open)\n' -X POST https://www.kosyachts.com/api/webhook/stripe
```

`/api/stripe/verify` matters most: on the old app it is a plain link that writes a
booking. None of these requests can change anything once the switch is on; with the
switch off they carry no sign-in and no signature, so the old app refuses them too.

Length of the night: the rehearsal's times, twice (steps 7 and 8 to 13), plus about 20
minutes for two redeploys (steps 2 and 4) and one build (step 18). Step 17 redeploys
nothing, on purpose.

### 16.6 Going back

| Stage | Where you are | What undoes it |
|---|---|---|
| 1 | Steps 1 to 7b: dark, nothing migrated | After step 7b the one August payment row is no longer in the old database: it is in step 7b's export file and on `pre-rebuild-<date>`, and stage 2's restore puts it back if it is wanted there. Remove the two variables, redeploy the old deployment, promote it. GitHub was never touched. **Then put the local `main` back:** step 1 fast-forwarded it to the new code without pushing, and a routine `git push` of it later would put the new app on the old database. In the folder, still on `main`: `git reset --hard origin/main`, then `git status` must say "Your branch is up to date with 'origin/main'". Then `git switch dev`: the new code is still on that branch, and the folder is back where it was before the night. Leave Vercel's automatic assignment of the production domain off until that is done. Expired checkouts stay expired (guests start again); Payment Links can be switched on again by hand in Stripe. Delete `pre-rebuild-<date>`. If step 5 ran, its fixes to the old data stay (they were reviewed, and the old app runs on them); to undo them too, restore `production` from `pre-fix-<date>` the way stage 2 restores, otherwise delete `pre-fix-<date>` once the site is checked. |
| 2 | Steps 8 to 17: migrating, new build not promoted | `neon branches restore production pre-rebuild-<date> --preserve-under-name failed-cutover-<date> --project-id plain-base-30929906`. Then check it, **before any `git reset`** (only the new code's runner has `--through`): `npm run db:migrate:prod -- --confirm-prod=<prod host> --through 0080_direct-deposit-since`. Expect "Migrating prod on <the prod host>", "Last applied: 0080_direct-deposit-since" and "nothing to apply": the same address reaches the old data again. It applies nothing either way. If it says "Last applied: 0087…" or later, the restore didn't take: stay dark and don't open the old site. Then stage 1, which ends with the `git reset` and the switch back to `dev`, but skip its "Delete `pre-rebuild-<date>`": after the restore production is that branch's child and Neon refuses the delete (16.1). `failed-cutover-<date>` and, if step 11 made it, `at-0087-<date>` hold the half-migrated customer data: keep them until the failed night is understood, then delete what Neon lets go, children first. The old site was dark with every write refused, and the branch was made only after Stripe got 503, so nothing is lost; Stripe sends the held events again. |
| 3 | Step 18: the build fails | Stay dark, fix, push again. The database is fine. To give up instead: stage 2, and just before stage 1's `git reset` put GitHub's `main` back to the old commit: `git push --force-with-lease origin <the commit written down at step 1>:main`. Without it the reset changes nothing, because step 18 moved `origin/main` to the new code, and `git status` would still say "up to date". It is a force-push, which the protection rule on `main` refuses until "Allow force pushes" is ticked on it (GitHub, Settings, Branches); untick it afterwards. Not tried. |
| 4 | After step 19: guests and staff are writing | **Fix forward.** Vercel's instant rollback is no way back: the old code can't read the new database. The new app can be paused while a fix ships only if its own maintenance switch was built and tested (16.2, 16.3 step 4); a merge from the old app doesn't give it one. Restoring `pre-rebuild` now would lose every booking and payment made since, while Stripe keeps the money: last resort only. `at-0087-<date>` is for looking things up, never for restoring. |

### 16.7 After

- In the folder, `git switch dev` once step 20 has passed: the night left it on `main`,
  and work lands on `dev`. If step 18 needed a fix, bring `dev` level with it:
  `git merge --ff-only main`, then `git push origin dev`.
- Keep `pre-rebuild-<date>` and `at-0087-<date>`, and the files in
  `~/kos-cutover-exports` (the pre-drop export is the only record of guests' old terms
  dates and captains' details outside the branch).
- Move each boat to its real owner with "correct owner" (Luke's list).
- Give each boat with no region a region, so it's back on the site.
- Fill in owner nets on the rates.
- On the 1st: owner statements go out. Read the list in the checks the day before.
- Marketing, before any campaign. A super admin enters the company's mailing address
  in Marketing: a campaign refuses to send without it (every marketing email has to show
  one). And before the first campaign to contacts carried over from the old site, get
  the lawyer's OK: 0087 brings every account and booked guest that the old site put on
  its list by itself over as subscribed (consent source `legacy:<list>`). That is a
  business and legal call, and the night doesn't change it. Send no campaign from the
  old site before the night. (Decided on 2026-12-23: marketing email is on for everyone
  who gives their email, rule 14.2. What to do before the first campaign is in BACKLOG
  section 7.)
- The first week: check what only production can show (the crons on their own, live
  webhooks, team alerts to real inboxes, texts, a real payout), and set up error
  monitoring.
- Later: the old trial database branches on Neon (`dev` as it is today,
  `redesign-base`, `redesign-pre-final-0087`, `development`) can go once nothing needs
  them; the dev site and local development get a fresh `dev` branch made from the new
  production.
- Delete the old app's local settings file: nothing reads it once `main` is the rebuilt
  app.
- From the night on, work lands on `dev`, and the live site changes by a pull request
  from `dev` into `main`. (The branches have had these names since 2026-12-18, 16.1.)

### 16.8 The night of 2026-12-22 (done)

Aidan said go at about 21:20 Eastern ("yes tonight ... just start now, it doesn't have
to be at midnight"). The coding agent ran it from its own worktree switched to `main`
(the folder stayed on `dev` for the other work), with `.env.local` linked from the
folder. Outputs are in `~/kos-cutover-exports/` (`rehearsal-20261222*.txt`,
`night-NN-*.txt`): customer data, never in git. Totals only here.

**Before going dark**
- A practice on a fresh copy of production passed in 43 seconds. Money per sail month
  was the same before and after in all 9 months, and both owner pull-back lists were
  empty. It found the same one August payment and 25 values to clear as on 2026-12-18,
  and 54 trips.
- The way back was practised on a copy of production (16.4 step 4) for the first time.
  The restore took 1.4 seconds, and the same address reached the old data at 0080.
- The click-through on a kept copy (16.4 step 3) ran on a local dev server with a
  throwaway super admin: about 40 admin and public pages answered without an error on
  production's data. One local run of `tick` and `daily` wrote 3 messages (one
  trip-details email and one balance email to guests, and one team alert), all of them
  on the first-tick lists. The copy's Stripe calls failed because it had test keys,
  which is expected. Every copy was deleted the same evening.
- `npm run check` passed. `dev` at `b82d1fe8` built on Vercel. Production's settings
  reach the same database as `PROD_DATABASE_URL`. Day-before steps:
  - A live Stripe Connect endpoint was made, with its secret in Production.
  - A Resend webhook (16.3 step 15) was made, with its secret in Production.
  - Automatic domain assignment was turned off.
  - The Stripe dry run found 0 open checkouts and 5 Payment Links.

**The night (times Eastern)**
- 21:04 step 1, the old app commit `e0f512b9`. 21:05 step 2: dark, and every path in
  step 2's check answered 503 except the Stripe webhook. 21:07 step 3: 5 Payment Links
  switched off. 21:09 step 4: the Stripe webhook answered 503. Step 5 skipped.
- 21:09 step 6, `pre-rebuild-20261222`. Step 7 passed in 49 seconds. Step 7b removed the
  one payment (exported). Step 8 took 15 seconds. In step 9 the report and the checks
  were identical to step 7's, money included. Step 10 filled 25 payments: 0 differed
  from the charge, 0 disputes, 10 PENDING (all on completed trips). Step 11 made
  `at-0087-20261222`. Step 12 exported and cleared 25 values and deactivated 1 login.
  Step 13 took 13 seconds (0107).
- Step 14: Aidan and Luke are super admins. Step 15: the pull-back lists said (none) and
  the insurance list was empty. Step 16: Aidan's go. Step 17: both maintenance variables
  were set to `0` rather than removed, because `vercel env rm` needs the owner's
  approval.
- 21:14 step 18: pushed `main` `e0f512b9..b82d1fe8`, and the build was ready in about 2
  minutes. Home, search, boat pages and the FAQ answered 200 on its own address.
  21:16 step 19: promoted. It was evening in Miami, so the first tick sends the guest
  emails its lists name (one trip-details email, one balance email); Aidan had waived
  the midnight start.
- Step 20: 54 trips filled, "All current." Step 21:
  - The live platform endpoint now has the 11 events the app handles.
  - The five crons are on the new deployment.
  - **Twilio had nothing to point:** the account the app uses owns no phone number.
    Every text it sent since September failed with Twilio's error 21660 (the From
    number isn't this account's). That was already true for the old app. Texts don't
    send until a number is in that account and set as `TWILIO_PHONE_NUMBER`.
- **The first runs on production (21:30), all OK.**
  - `marketing-sync` pushed 1 contact to Resend.
  - `tick` expired the 10 old PENDING checkouts through live Stripe: 0 failed, no trip
    deleted.
  - `tick` sent one trip-details email and one balance email to guests, and one team
    alert. All three were SENT through Resend from production, and they are the ones
    step 15's lists named.
- After the night:
  - Vercel's automatic domain assignment was turned back on, so a merge to `main` goes
    live without a manual promote.
  - The docs were pushed to `dev` and `main` together.
- Not checked by the agent, left to Aidan and Luke:
  - Signing in on the live site (by emailed code and by Google) and the signed-in
    pages there.
  - The home page form.
  - A live Stripe event reaching the site: none arrived that evening. The endpoint
    uses the same secret the old app used.
- For Luke, before 8:00 Eastern on the 23rd (step 23, lists in
  `night-15-checks.txt`):
  - The open leads the 13:00 UTC daily run closes as "no answer".
  - The guests with an open quote who can't sign in on their own.
  - The boats with no region (off the site until they get one).
  - No owner's payout details were waiting, and nothing was stuck at Reserved.

**Leftovers, cleaned the same night** (Aidan's OK: "Delete leftovers", and "other old
code or files ... we don't need anymore").
- Vercel: 52 old deployments deleted. That is every build of the old app, so none can be
  promoted or rolled back to over the new database, plus every old preview of `redesign`
  and `dev`. Two are left: the live site's and the dev site's.
- Vercel settings removed: `MAINTENANCE` and `MAINTENANCE_WEBHOOKS` (a missing switch is
  off; 16.2 says how to add them back), and the four no code reads
  (`NEXT_PUBLIC_API_URL`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_LIVE_PUBLISHABLE_KEY`,
  `XAI_API_KEY`), from every environment.
- Code: the one-time switch-over scripts and their npm commands are removed (16.1's
  note).
- On Aidan's Mac: `.env.local.old-app` and the folder `go-live-audit-2026-12-09/` went
  to the Trash.
- Kept:
  - Neon `development`, `redesign-base` and `redesign-pre-final-0087`. The dev site's
    database `dev` is built on them, and Neon deletes no branch that has another built
    on it.
  - Neon `production`, `pre-rebuild-20261222` and `at-0087-20261222`.
  - Stripe test mode's one endpoint (the dev site's).
  - The exports in `~/kos-cutover-exports/`.
