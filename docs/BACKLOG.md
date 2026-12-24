# KOS — what's left to do

The parked list, in rough priority order. `docs/APP-STATE.md` describes how things
work; this file is what we've decided to do later. Last updated 2026-12-23 (discount
codes, marketing email and the mailing list, section 7; 2026-12-22: the marketing pass;
2026-12-20: brokers and other trips' numbers, done; 2026-12-19: the road from here, the
go-live items, the boat counts and the 2026-12-18 sweep's findings; the rest is as of 2026-11-18), after waves 0
to 5 of the portal redesign (`docs/PORTALS.md` 13.1 and 13.3 to 13.7), the night UI
pass, the People and sign-in pass, brokers and their clients, signing in, messages
on trips, owner setup and invites, what owners see of the guest, every booking
asking the owner, and Financials with the stored trip figures on branch `dev`. Items the rebuild finished are listed at the end.

---

## The road from here (2026-12-19)

One line of work at a time, in this order. The detail of each step is where it points.

**2026-12-22: steps 1 and 2 are done. The switch-over ran that night and the rebuilt app
is live (APP-STATE 16.8).** What it left open:
- **Texts.** The Twilio account the app uses owns no phone number, so no text has sent
  since September (Twilio error 21660), on the old app or the new. The code is ready
  (2026-12-24). In this order:
  1. Put this version on the live site, so the two sign-up boxes are there to be seen.
  2. Register a second A2P campaign with Twilio (its words are ready in
     `TWILIO-REGISTRATION.md`), on its own messaging service: links and
     phone numbers yes, the two boxes as the opt-in, sample texts with no alcohol. $15 once
     and $1.50 a month, up to 5 business days. The one from 2025 says no links and can't be
     edited, and trip texts have links.
  3. Once it's approved, buy a local number ($1.15 a month) into that messaging service.
     Set the service's incoming address to
     `https://www.kosyachts.com/api/webhook/twilio#rc=2&rp=all` (POST), its Advanced Opt-Out
     replies for STOP and HELP, and turn on auto-recharge.
  4. Set `TWILIO_MESSAGING_SERVICE_SID` and `TWILIO_PHONE_NUMBER` in Production, and
     redeploy. Send one test, then reply STOP and START to it.
  5. Delete the 2025 registration.
- The live site's `CRON_SECRET` is 11 characters. Vercel sends it to the crons itself,
  so a longer one can be set any time (then redeploy).
- The rest of step 3 below.

1. **Before the night** (APP-STATE 16.3). What is left:
   - The last case of the payment test pass (APP-STATE 16.3 step 10): direct deposit
     end to end, which goes through Stripe's bank form and is Aidan's or Luke's to do.
     The other four passed on 2026-12-18 (APP-STATE 16.1).
   - Stripe's live mode (APP-STATE 16.3 step 12): the Connect endpoint and its setting
     the day before, the platform webhook's events on the night. The payment method
     configuration is made and set (2026-12-18: no Affirm, no Klarna). Production's
     settings were checked the same day (step 11): nothing the night needs is missing.
   - Luke's money rules in Settings (the deposit, when the balance is due, the fee) and
     what happens to KOSi's lead email. Both are under "Waiting on Aidan" below.
     Proposed with them: the Dashboard's "Revenue" reads "KOS net" until step 4.2 gives
     him his own number.
   - Pick the night: not the 1st to the 3rd of a month, with Luke free the next morning.
   - The rest of the rehearsal on a copy of production (APP-STATE 16.4 steps 2 to 4):
     the read-through with Luke, the click-through on a kept copy, and the way back
     practised on a copy of production. The chain itself passed on 2026-12-18
     (APP-STATE 16.1).
   - A paid booking and a refund on the dev site, with Stripe's events in the shape the
     live site will get (APP-STATE 16.1).
   - The other calls under "Waiting on Aidan" that block the night: List your boat, the
     one login that isn't ACTIVE, boats with a past insurance date, owner statements on
     the 1st, old proposal links, what 0094 drops.
   - The small fixes of APP-STATE 16.3 step 5.
   - In Vercel: check that Fluid compute is on and that Production's `DATABASE_URL` is
     the `-pooler` host, and call one cron on the dev site with the secret (APP-STATE
     16.3 step 4).

   New work lands on `dev` and shows on dev.kosyachts.com. Since the night, a change
   with a migration goes live in two steps (`docs/WORKING-TOGETHER.md`).
2. **The night** (APP-STATE 16.5). `main` becomes the rebuilt app.
3. **The week after** (APP-STATE 16.7). What only production can show, error monitoring,
   each boat to its owner and its region. Then the tidy: the trial database branches
   go, local development gets a fresh branch from the new production, and the Vercel
   project's Preview settings stop being production's.
4. **Then the back office Luke runs the business with**, a piece at a time, each one
   usable by itself. Drafted 2026-12-13 from a read of KOSi; it waits on Luke's answers,
   and the full design is kept outside this public repository.
   1. A charter logged in a minute: the boats KOS brokers, a captain by name, the
      QuickBooks method, a follow-up date.
   2. His numbers: one money ladder (GMV, expenses, REV) and gratuity as its own line.
   3. The countdown to departure: a readiness checklist on the trip and a morning brief.
   4. Who sees money: operations and finance roles. **Built 2026-12-21** (Operations,
      Finance and Marketing; the Dashboard rebuilt with Hide money; BUSINESS-RULES 13).
      Each choice below was the safe default and waits on Luke's yes:
      - Operations sees the guest's price, payments and balance, and can be assigned
        trips; Finance records and corrects Zelle, cash and check payments only.
      - Team alert emails carry no amounts, for everyone (rule 13.8, from KOSi).
      - Moving a boat to another owner, the owner's team and owner-team logins stay with
        admins and super admins.
      Left for later: a log line when someone opens Open as owner; a notice to an owner's
      old address when their contact changes; "View as" for a founder; changes for one
      person rather than a whole role; a Sales role with team commission (with step 5).
   5. The team's split.
   6. Money in from the bank (optional).
   7. Past years as read-only rows (on request).
5. Everything else in this file, in its own order.

### Raised by Aidan on 2026-12-21, for later

- **The owner setup.** Owners can be managed from the admin and from their own portal
  (and a test owner account shows both sides); how the two fit together, and what the
  owners themselves should do, needs sorting out with Luke.
- **Regions.** Only Miami, Chicago, Connecticut and Greece exist, boats sail in other
  places too, and boats are assigned to regions. Decide what a region is for (search,
  money reports, the team's time zone) and which ones the business needs.
- **Automations.** Settings > Automations shows them, but they can't be tested, changed
  or switched off from there.
- **A marketing area: done 2026-12-22.** Marketing is its own pill at the end of the top
  bar (Campaigns, Mailing list, Blog; PORTALS 3.3), no longer in Settings. The pass on
  its campaigns and list that followed is done too, and Offers joined it on 2026-12-23,
  with marketing email on by default; what's left is section 7.

Added 2026-12-22, in the order Aidan wants to take them:

- **The access levels: reviewed 2026-12-22.** All five kept, none added (Sales waits
  for the team commission split; a crew level is the captain/crew job). The fixes that
  needed no decision are done (BUSINESS-RULES 13.14 and 8.1). Aidan, 2026-12-22: the
  levels stay as they are, and the super admins give them in Settings > Workspace
  members; sign-in stays as it is for everyone. If Finance should later send balance
  links or pay owners, that's a small change to the Finance level. Ticking single
  permissions per person would need its own table, so it waits for after go-live.
- **The Directory page** needs its update (after the access levels).
- **The Dashboard, Trips and Calendar.** Trips and Calendar may become one; talk first.
- **Money.** What the Money tab should hold; talk first.

## Waiting on Aidan

Decisions only you (with Luke, where it says) can make. Each has a default or an interim
build, so nothing is blocked.

- **Go-live: what the one-night cutover still waits on (2026-12-13).** The runbook is
  APP-STATE section 16 (SCHEMA section 13 has the reasons). These block the night:
  - **The night itself.** Not the 1st to the 3rd. The new build is promoted between
    midnight and 9:00 local time of every region with trips, because the first scheduled
    run emails guests within 15 minutes whenever it's later than that. Agree a give-up
    time with Luke.
  - **Luke's money rules.** Built: flat 3.99% on every trip, 50% deposit, balance due 7
    days before, a quote holds the date 48 hours. Production: 3.99% + $0.99 on cards
    only. Luke's written answers: no fee, 25%, no hold. Settings values, but the terms
    and cancellation pages must match, and `TERMS_VERSION` goes up.
  - **List your boat:** ship the restyle (committed as work in progress, `ff02cec6`)
    after one signed-in click-through, or revert that commit.
  - **The one login that isn't ACTIVE** (one on the dev copy; production is thought to
    have one): deactivate or activate. The pre-drop fix refuses without the choice.
  - **KOSi's leads (with Luke).** KOSi finds website leads by the old team email: subject
    "New inquiry", a "Customer" line. The new app sends "New lead: …" with "Guest", so
    KOSi stops getting leads at the promote, with no error. Keep the old wording in the
    new app (a small change, not made), change KOSi's search, or switch its intake off.
  - **Boats with a past insurance date (with Luke).** The new app refuses to book or
    quote them, for guests and staff; production never checked. The rehearsal lists them
    ("Boats whose insurance date has passed"). Per boat: the right date, no date, or off
    sale.
  - **Owner statements on the 1st (with Luke).** They send by themselves on the 1st to
    the 3rd, built from migrated rows, and nothing pauses one job. The rehearsal lists
    who gets one. If they shouldn't go, a guard has to be built first.
  - **Guests whose old proposal link stops working on its own (with Luke).** The link
    now asks for a login with the quote's email. Guests with no email, or only a
    marketplace relay address, are stuck. The rehearsal lists them; someone calls them
    or puts an email on their record.
  - **What 0094 drops without asking.** Old address fields on logins and a few boat
    fields. The rehearsal counts them ("What 0094 drops"). On the dev copy: 5 logins
    with a state, 2 with a postal code, 1 with an address, no boat text. If any is
    wanted, it's added to the pre-drop fix's export before the night; otherwise the only
    copy is the branch kept at 0087.

- **Booking sources (2026-11-19).** 0107 made Luke's list the trip's and lead's source:
  Direct, Referral, Broker, Website, Google, Phone, Instagram, Boatsetter, GetMyBoat
  (his "GMB"), Bach, Other. Built on these defaults:
  - Bach is a marketplace like Boatsetter: the guest pays Bach, so KOS adds no service
    fee and only the team (trip:discount) may pick it. Right? And on the old sheet's Bach
    trips, did KOS really charge no fee? 0107 leaves them on their old source and fee;
    moving one to Bach in its details takes the fee off and redrafts its lines.
  - The old contact methods Text, Email, WhatsApp and Walk-in became Direct. A lead saved
    as Phone counts as already answered (staff were on a call). One saved as Direct
    doesn't: Direct also covers an email, text or DM still waiting on a reply, so it stays
    reply-due, walk-ins included. An "Already replied" switch in the lead composer would
    let staff say so; not built.
  - Migrated trips got the old sheet's own source back where it said Direct, Broker or
    Google: those 0087 filed under Website or Other, and those whose sheet value 0087 didn't
    read (it fell back to the old booking's source). A trip someone had since set to one of
    those on purpose was repaired too (nothing records that they did). 0107 never moves a
    trip into or out of a marketplace (Boatsetter, GetMyBoat, Bach), since that changes its
    fee: the rebuild report lists those trips, for staff to change in the trip's details.
  - A trip typed in with no lead starts on Phone, as before. Direct instead?

- **Financials: Luke's money questions (2026-11-18).** Money > Financials is built on
  these defaults; each answer that differs is a small change.
  - Is the month's headline ("GMV") the price of the trips sailing in it, or the cash
    that came in? Built: the price, by sail month; cash is its own block (Money in).
  - Does the company take include what KOS nets from trips, or only other income less
    overhead, as the sheet's formula reads? Built: it includes KOS net.
  - Is the sheet's "Broker" a source someone picked or "a broker's client"? Built: the
    source staff pick (0107 made the sheet's list the field's options, see below).
  - Who may see overhead and the company take? Built: super admins only, who also enter
    them.
  - Should a cancelled trip count in "Trips", and which month holds what it kept? Built:
    it isn't counted (it shows apart), and what it kept is in the month it would have
    sailed.
  - Should the page take a typed-in bank balance, to show what to move? Not built: it
    stops at "Should be on hand".
  - What are "Month Future" and "Real Balance" on the sheet's month block? Not built.
  - Is the sheet's "Total Rev" KOS net (after commissions and card fees)? Built as such;
    KOS keeps and KOS net are both on the statement.
  - Bookings by source: by the day booked, or the day the trip sails? Built: booked.
  - Commission "per month": the month the trip sails, or the month it's paid? Built:
    both columns (Earned, Paid).
  - The categories. Income: Yacht management, Merchandise, Other. Overhead: Payroll,
    Rent, Software, Marketing, Insurance, Accounting and legal, Other. Right?
  - Are the boats on the KOS fleet account really owed no owner pay? Most boats are on
    it, so Owner share reads near zero. A fix is to the owner accounts, then
    `npm run db:figures`.
  - Is a trip "still to sail" until it starts or until it ends? Built: until it ends.
  - Is money sitting in an owner's Stripe balance "sent"? Built: yes (it has left KOS's).
  - Should a chart come back? None is built; it needs an admin chart look you approve
    first.
- **A monthly amount's change can't be undone or set further ahead (2026-11-18).** In
  Financials' Company, a monthly amount is changed or ended from a month between its first
  and next month. Once it has an end, it can't be changed again, so a change set for next
  month can't be taken back, and a change two months out can't be set. Say if either
  should be possible.
- **The listing's Location step doesn't mark trips (2026-11-18).** Changing a boat's
  region changes the time zone of its trips that have no region of their own, so those
  trips' stored figures must be marked as behind. Staff's boat settings do that
  (`markFiguresStaleForBoat`); the owner's List your boat Location step
  (`features/owner-listing/listing.data.ts`) sets the region on a listing
  that isn't approved yet without it. Such a boat isn't taking bookings, so it normally
  has no trips and nothing goes wrong. That work is committed now (`ff02cec6`) and the
  step still doesn't mark them: it should call the same function, or refuse the change
  once the boat has trips.
- **`npm run db:rehearse` stopped at 0100 (2026-11-18); it runs to the end now
  (2026-12-13).** The rehearsal runs the pre-drop fix (`database/scripts/pre-drop-fix.ts`,
  SCHEMA §11) between 0087 and 0088, which exports and clears what 0088's, 0100's and
  0102's guards refuse on (0088's since 2026-12-18). Two things are still yours:
  - The one login whose status isn't ACTIVE: deactivate it or activate it at the cutover
    (`--inactive-logins`). The fix refuses without the choice.
  - `npm run db:rehearse -- --fixtures` fails at its own check ("history payment of b:c1
    is nothing, expected SUCCEEDED OTHER 70000"). Not looked into: the fixtures date
    their trips from today while 0087's paid-history cutoff is the fixed 2026-10-22, so
    the cases meant to end before the cutoff may no longer do so.

- **The "Reserved for" badge isn't a hold yet (2026-11-12).** On an Instant Book boat the
  booking page shows a green "Reserved for 9:59" countdown, as you asked. Nothing is held
  while it runs: the time is held only once the guest presses Pay (rule 10.1: a checkout
  in progress holds the time), so two guests on the same time both see "Reserved", and
  one of them is refused when they pay.
  At zero the page checks the time again and starts over. Before this is live, either
  build a real ten-minute hold for a signed-in guest (a booking-rules change: who may
  hold, how the guest's own hold lets them through, how it's cleaned up), or change the
  badge's words. Your call.
- **"Text me updates" on the booking page does nothing for a new guest (2026-11-12).** The
  tick records consent, but a guest who signed up on the booking page has no phone number
  on their account, and only a verified phone reaches their customer record. Decide
  whether the booking page should ask for a phone number.
- **The service fee's (i) note (2026-11-12).** It reads "One fee on every charter, the
  same however you pay. It covers the KOS Yachts booking platform and our team's support
  before and during your trip." It leaves out "processing" on purpose (rule 4.2: a fee
  that reads like a card fee falls under the surcharge rules). The lawyer who signs off
  the fee's name should see this wording too.
- **The trip reference (asked 2026-10-28).** Today a trip shows as `KOS-1005`: the
  `trip.number` column counts up from 1001. Proposed instead: a short random code like
  `K7HQ2M` (6 letters and digits, no look-alikes such as 0/O or 1/I), stored as
  `trip.public_id`, the way airlines and booking sites do it. It reads well on a call,
  doesn't tell anyone how many trips KOS has run, and can't be guessed. One migration,
  then every place that prints or searches the number (emails, texts, Stripe, the
  search bar). Say yes, and what to call it on screen ("Trip K7HQ2M" or
  "Confirmation K7HQ2M").

- **A look from the UI pass (2026-10-28).** Settings-style rows (`EditableField`) show
  a quiet gray label over the value, like every other row, instead of the gold label.
  The same component draws the public `/profile/settings` page, so guests see it too.
  Keep it, or put gold back (two class strings)? (Record payment, the other call, was
  settled on 2026-10-30: gold while a balance is due, glass once it's paid. The green
  is gone.)

- **From the night pass (2026-10-30).** Each is built the way described until you say
  otherwise:
  - **The owner portal is light now** (the site's sand and white, navy and gold), and
    the broker portal stays dark like the admin, since brokers work the same screens.
    To put the owner back on the dark theme, change `data-owner-theme` to
    `data-admin-theme` in `app/(protected)/owner/layout.tsx` and `OwnerGlassFrame`.
  - **Deleting a login: settled** on 2026-11-06. A login with any history can't be
    deleted, only deactivated (SCHEMA-REVIEW 4.7). Role changes on its own row that name
    nothing else don't count as history, so a login made by mistake can still be
    deleted. The same rule now covers a guest record and a broker record with no login,
    each from its own ⋯ (ARCHITECTURE section 9).
  - **What a broker preview shows.** An admin who is also a broker sees, under
    `/brokers`, only their own trips in the list, but can still open any
    trip by its address, because trip access goes by the person's roles, not the
    portal. A real broker gets Not found. Should `/brokers` refuse someone else's trip
    for an admin too, so the preview is exact?
  - **Where a record's hero buttons go.** The guide says bottom right on the photo (the
    trip and boat pages do that); the lead page has them top right by the name. Pick
    one.
  - **One set of words across pages.** The Trips lanes say Booked, Done and Closed while
    the trip page and search say Reserved, Completed and Lost. Trips and search name a
    boat "2019 Azimut 55 Flybridge"; Money and the owner pages say "55' Azimut
    Flybridge on Biscayne Bay". Pick one name for staff screens.
  - **Owner photo uploads** now go in ImageKit's `/boats/{id}-{boat name}` folder, the
    one staff uploads use, instead of one named after the public title. Nothing already
    uploaded moves.
  - **Data to clean with Luke** (SCHEMA-REVIEW 4.4 has the rest): KOS-1005 sailed Oct 28
    but is still Reserved; add-ons are in Title Case ("Cooler With Ice"); test rows (UI
    Check, Test Owner 2 on Aidan's email, Chris Klain twice, "testbroker broker",
    +1 (000) 000-0000 phones); the 521 ft "52ft Prestige"; boats with 400+ guests;
    KOS-1005's hero photo is a 100 ft Azimut on the 55; captains and crew whose login is
    a `@kos.placeholder` address.
    - **The test rows and the 52 ft Prestige: decided** on 2026-11-06 (APP-STATE section
      13). `database/scripts/clear-trial-test-data.ts` deletes the approved list, with
      the placeholder phone and the boat's length, once it has been reviewed; "testbroker
      broker", Test Owner and the placeholder captains and crew stay. The second Chris is
      the broker record with no login, deleted from its ⋯ after trying Deactivate on it.

- **From the sign-in review (2026-10-30).** The fixes that needed no decision are built
  (ARCHITECTURE section 9, "Sign-in safety"). These need you:
  - **Hold payouts after a Zelle change?** When an Owner changes their Zelle contact or
    how they're paid in the portal, the change now goes on the owner's timeline (old and
    new, and who) and the team gets an alert email: "If it looks wrong, call the owner
    before sending any Zelle." Nothing is held, so the next Zelle staff send goes to the
    new contact. Should To pay hold an owner's Zelle payouts for about 48 hours after a
    change (or until staff confirm it by phone)? The change time is already in the
    history, so no migration is needed. Built as: alert only, no hold.
  - **Turn Neon Auth off.** Neon's own hosted login service was switched on for the
    trial branch on Oct 21 at 10:47 PM Eastern, probably a click in the console while
    setting it up. KOS doesn't use it (KOS runs its own Better Auth), but it added a
    separate `neon_auth` set of tables (0 users) and a public sign-up address anyone
    could use. It's linked to nothing in KOS.
    - Trial: run `neon neon-auth disable --branch dev --delete-data` (the Neon CLI
      in `~/kos-app` is already linked to the project).
    - Production and development: in the Neon console, open the project, pick the
      branch, and open its Auth page. If it shows an Auth URL, it's on: turn it off and
      delete its data (if the console has no off switch, use the same command with that
      branch's name).
    - Don't delete the `neon_auth` schema by hand with SQL. The project is in your
      boss's Neon org, so this is your click (SCHEMA-REVIEW section 5).
  - **The small cleanup migration** (SCHEMA-REVIEW section 7, step 2). The dead columns,
    the two-factor table and the unused indexes are out in 0094 (2026-11-04, the tidy-up
    before Batch 3), with `username` leaving the code in the same change. Still to come:
    the useful indexes in, the database checks (now also lowercase emails), the statuses
    (4.6), and the captain and insurance dates. Its safety rules are written down there:
    the rebuild fixture's duplicate-case email, and the one foreign phone fixed by asking
    the guest, not by adding +1. Say go and it gets written; you run it on the trial DB
    the usual way.

- **The owner contact.** The contact email is settled (Luke's A11, built 2026-11-09): it
  keeps getting every request after people join, without the pay, and so does the text
  to the contact phone. Still open: should
  `contact_phone` follow the main owner once they sign in? Until you decide:
  - every email recipient, Managers and the contact email too, gets the same answer link
  - whoever ticks "Text me future requests" turns texts on for the account's contact
    phone, which may not be theirs
  - the owner's **Contact details** and **Notifications** (text consent) in the account
    menu aren't built, since both depend on it
- **+ → New owner** still opens the old New owner sheet, with no boat. PORTALS 9.8 says
  it should be the Set owner sheet. Keep it, drop it, or make it the sheet?
- **Fill nets marks every rate it fills "Set by hand",** since it keeps today's guest
  price, so later margin changes won't move those prices. Is that what you want?
- **The extra code renames** from wave 2: `monthly_summary` and `kosKeepsByBoat`. Keep
  them? (`getMonthlyTrend` and `monthlyFigures` went with the old Today page, 2026-11-19.)
- **The cancelled-trip commission (with Luke).** Built as the default: the broker's
  rate, frozen at booking, on what KOS kept after refunds, locked at the cancel and
  payable the day after. A Lost trip pays none. Confirm or change it (BUSINESS-RULES 2.6,
  Luke #20).
- **Luke's list.** Nothing moves until it's in:
  - **The owner move.** Apply it with the Set owner sheet, from each boat page's Change:
    the owner, why it moves, the nets, and the invite for a new owner. No boat has moved
    and no invite has gone out; KOS fleet still holds 223 of 229 boats (counted
    2026-12-19).
  - **Trip 1003's $4,500 payout.** KOS-1003 (Completed, Aug 24, on the 92ft Leopard w/
    Jacuzzi & Club) carries $4,500 of owner pay, and a $4,500 "paid outside the app"
    payout is recorded against KOS fleet. KOS's own boats have no owner pay, so the boat
    really belongs to an owner who isn't set up. The boat's owner notes hold a contact
    from the old spreadsheet, the same one as on the 70ft Viking Princess, who matches no
    owner record. Once Luke says whose boat it is, void the payout and record it again to
    the real owner, or just void it (PORTALS 12.5).
  - **The 7 live boats with no rate:** rate them or hide them. All in Miami, on KOS
    fleet, off Instant Book: 112ft San Lorenzo (trip 1001, Lost, and one inquiry), 120ft
    COI Event Yacht, 125’ COI Event Yacht, 130 Foot Luxury Charter Yacht, 130ft COI Event
    Megayacht, 137ft Custom Luxury Charter Yacht, 222ft Luxury Mega Yacht.
- **Undo after a Needs you action.** None exists. Build one, or leave it?
- **Referrers without a login (Luke's B47).** Luke wants hotel concierges, travel agents
  and event planners to earn about 10%. Only a broker who signs in has clients and earns
  (BUSINESS-RULES 2.6). Since 2026-11-06 Add person > Broker makes the login with the
  record, at a rate, so each referrer can simply be added as a broker; no screen makes a
  record with no login any more. Still open with Luke: their rate, and whether a
  referrer who'd never sign in needs anything else.
- **A broker made an admin loses their unpaid commission.** Admins never earn, so once a
  broker's login is also an admin's, their record no longer counts as a broker. The next
  stage move or reassign on each of their trips cancels its unpaid commission ("the
  trip was reassigned"), and the trips stay assigned to them. Keep that, or pay what
  they'd earned before the change? Built as: cancelled. Still open (L4). Since
  2026-11-06 one login can't be an admin and a broker (the Access row refuses it), so it
  happens only when Broker is taken off and Admin given; the former broker's page then
  shows, read-only, what they're still owed.
- **From adding brokers, captains and crew (2026-11-06):**
  - **A broker fixing a typo** in their own client's details once the client has a
    login: today only the team can. Allow it, or leave it with the team?
  - **The spelling of Chris's name** (Klain or Klein): waiting on Luke. His admin login
    keeps the name it has.
- **Messaging and marketing: talk with Aidan (2026-11-06).** Aidan wants one fuller talk
  before the rest is built. Marketing email was settled on 2026-12-23; texts and live chat
  are still to cover:
  - **Everyone on the offers list by default? Decided 2026-12-23: yes, by email.**
    Marketing email is on for everyone who gives KOS their email. One plain line says so
    where they give it, and every email has an unsubscribe link (rule 14.2, still marked
    for the lawyer). Built (section 7).
  - **The "Send me offers and news" box** at sign-up (Luke's A14). Not needed any more: the
    line by the button took its place.
  - **Offers by text** need a clear yes from the guest (rule 14.1).
  - **A live chat** on the website and in the app. (Luke's A13: replies to our texts
    and messages in the app go to the main phone number.) Since 2026-11-07 each trip has
    messages between its guest and the team on the website ("Left open by messaging"
    below); there's no chat before a trip exists, and none in the app yet.
- **From signing in (2026-11-06).** Each is built the way described until you say
  otherwise:
  - **One order in every menu:** Admin, Broker portal, Owner portal, Captain dashboard,
    the order signing in uses. The website's avatar menu and the profile's side menu
    used to list Owner portal before Broker portal.
  - **Tries at a code, per network,** went from 5 to 30 in 10 minutes, so an office
    behind one connection isn't blocked. Each address still gets 3 codes of 5 tries.
    One line in `auth.ts` puts it back.
  - **Google's "This email already has an account"** on the sign-up page now says to
    sign in with a code by email, as the sign-in page does, not with a password.
- **From owner setup and invites (Batch 6, 2026-11-09).** Each is built the way
  described until you say otherwise:
  - **The contact email sees the pay only until someone joins.** Before that it's the
    only address the requests go to, as before; after, it reads like a Manager's.
  - **The text to the contact phone follows the same rule.** It used to always show
    "You'd earn"; now it leaves the pay out once someone has joined, so the contact's
    email and text agree.
  - **A new password made on the invite page skips the confirm-email code.** The invite
    link counts as proof of the email (it is only ever emailed to that address), and
    joining confirms it. So anyone holding the link can make a password login for the
    invited email and join, without the inbox. If they leave before joining, the login
    stays unconfirmed, like a normal sign-up's "Later".
  - **The invite page starts on "Email me a code"** to the invited email, with Google,
    Create a password, Sign in with a password and Code by text under it.
  - **The invited email never reaches the browser.** The code and a new password are
    sent from the server with the invite's link as the key; the page shows only
    "j•••@gmail.com". Their per-caller limits are kept in each server's memory, like the
    text sign-in's (Better Auth's per-address code limit still applies).
  - **Joining is automatic only when coming back from signing in.** Someone already
    signed in with the invited email who opens the link presses Join.
  - **Google, a text code or a password with another email** lands on "Not you? Sign
    out": the invite still works only for the invited email.
  - **New owner invites straight away**, before any boat is moved to them: their portal
    shows no boats until the team moves them.
  - **New owner keeps an optional Zelle field.** Until money out changes (Batch 9), only
    a super admin can add it later on the owner's page.
- **From what owners see of the guest (Batch 7, 2026-11-09, Luke's A2).** Each is built
  the way described until you say otherwise:
  - **"The price KOS charged" is the trip's total:** every line (charter, cleaning,
    add-ons, the service fee, less any discount or refund credit), labelled "Trip
    price". On a trip with more than one boat it's the whole trip's total, so each
    owner sees the other boats' share of it too.
  - **Only on charters the owner is part of:** asked, answered, or booked (and maybe
    cancelled since). A quote on their boat they were never asked about shows the
    guest's first name only, and the boat's calendar never names the guest of a charter
    that was its earlier owner's.
  - **The charter list and the calendar name the guest** (the list the full name, the
    calendar the first name on the box and the full name in its screen-reader label,
    as the staff calendar does). Email, phone and the price
    are one tap away on the charter page: list rows are links, and an Owner's row
    already shows their pay.
  - **Every request email carries the guest's name, email and phone and the trip
    price,** to everyone it goes to, the company's contact email included. Texts carry
    none of them.
  - **The answer link shows the first name only, and no price either**, since it can be
    forwarded. It points to the owner portal for the rest. Note the request email that
    carries the link already has the guest's full name, email, phone and the trip price
    in its body, so forwarding the email passes on what the link holds back. Keep the
    details in the email, or move them behind sign-in too (the email would then say
    "a guest of 8 for your boat" and link to the portal)?
- **From every booking asking the owner (Batch 8, 2026-11-10, Luke's B21, B22, B33,
  B36).** Each is built the way described until you say otherwise:
  - **"The team confirms with the owner" means the owner's OK is in:** the owner's own
    yes (link or portal) or the team's after a call (phone or text), and nothing on its
    own. The trip is Confirmed, as before, once every boat has that OK and a captain,
    without a separate Confirm press. If Luke wants the team to press Confirm even after
    the owner's own yes (B22's "second confirmation"), that's a Confirm booking button
    and a Needs you row: say so.
  - **Ask {owner} and send now sends the quote at once** and asks the owner with it, so
    the guest may pay before the yes (B36). A website request still sends the guest the
    link on the owner's yes, or when staff send the quote sooner; only Instant Book
    takes payment at the moment of booking ("pay now").
  - **The guest can't pay for a boat whose owner said no** (before anything is paid):
    "The boat can't make this date. We're finding you options." Everything else can be
    paid before the owner answers.
  - **A KOS fleet boat is "Owner not set up"**: nobody is asked by link (its real owner
    has no account). It becomes a Needs you row, "Call {boat}'s owner" with Record their
    OK, once the trip is booked (not while it's only quoted), due the not-confirmed
    window before the start like an owner's unasked boat. With 223 of 229 boats on KOS
    fleet (counted 2026-12-19), every booked trip makes one of these rows until the owners
    move.
  - **"I already have the owner's OK" covers every boat**, KOS fleet too, on the send.
  - **After payment, an owner is asked again only when no ask is running** and they
    haven't said no. One whose ask ran out unanswered is asked afresh, with "The guest
    has paid." One whose ask is still running (Ask {owner} and send, a website request)
    isn't asked again, so their link keeps working: they get one email, "The guest paid:
    can {boat} do {when}?", with the same link and deadline. Email only, no text.
  - **An owner who said yes before the guest paid** gets "Booked: … the guest paid"
    (`owner.new_booking`), with no Can't do it link. The pre-approved "Can't do it"
    path is gone; an owner who can't do a booked charter after all calls KOS.
  - **A no on a booked charter** offers no "Block these dates" (it never blocked
    anything there): the trip keeps its dates, and staff offer another boat or a super
    admin refunds.
  - **The two trial trips with an automatic OK** (KOS-1006 and KOS-1007, both Confirmed
    on KOS fleet boats, Nov 12) keep it as history; their owner line reads "OK recorded
    automatically".
  - **Small words:** the owner's boat page tab "Rates and rules" is now "Rates"; a
    Reserved trip with a balance reads "Your date is reserved: we're confirming it with
    the boat" (Confirmed still reads "You're booked"); the receipt says "We're
    confirming your date with the boat"; a trip held because the boat's owner said no
    reads "The boat can't make this date", then "We're finding you options and will be
    in touch."
  - **Committed as 909492ce** (2026-11-10), and 0098 is applied to the trial. An
    owner who says yes after the guest paid gets no separate "Booked" email: they
    already had "The guest paid: can {boat} do {when}?", and the link's thanks says KOS
    confirms the booking. Say if they should get "Booked" as well.
- **From money out waiting on a super admin (Batch 9, 2026-11-10, Luke's B37, B39, B42).**
  Each is built the way described until you say otherwise:
  - **Committed as 234d32b6** (2026-11-10), and 0099 is applied to the trial: every
    owner's Zelle or bank, "Test Owner"'s included, now waits for Approve, and every trip
    boat's pay for a Release.
  - **Release is for direct deposit; for Zelle, Mark sent is the release.** A super admin
    sends the Zelle and records it, so a second press would add nothing. Release shows
    only once the trip is over, nothing holds the pay, some of it isn't in their bank
    yet, and their bank is approved. Pressing it twice records one release.
  - **Money already in a Zelle owner's Stripe balance is released to their bank.** When
    a guest's card payment put the owner's share in their Stripe balance and the owner
    then chose Zelle (or set up direct deposit again after the trip), that part gets a
    Release like direct deposit (To release, Needs you, the owner face) and goes to their
    approved bank on the next run; the rest is a Zelle row. Before this it sat in their
    Stripe balance with nothing showing it. The alternative is pulling it back to KOS and
    sending it all by Zelle: say if you'd rather.
  - **Release doesn't send at once.** The next morning's `owner-payouts` run sends it
    (the dialog says so). A "Release now" that calls Stripe straight away is a small
    change if you want it.
  - **A release stands while the pay is as it was.** Any later decision on owner pay
    (`owner_pay_set_at` after the release, even at the same amount or from the rates)
    needs a new Release, and so does a trip boat that moves to another owner (a swap or
    Move boats).
  - **The guest's card payment still goes into the owner's Stripe balance at once**
    (KOS makes every payout from it: manual payouts). Release and Approve gate the
    deposit to their bank, not that transfer.
  - **Approve takes what waits, as it stands**: the Zelle, the Stripe account and its
    bank's last four, whichever of them waits. A bank Stripe can't pay out to yet isn't
    shown in the Approve dialog, so it isn't approved with the Zelle: it waits for its
    own Approve once Stripe turns its payouts on. Switching between a Zelle and a bank that are both
    approved needs no new Approve. A bank is told apart by its Stripe account and last
    four only (KOS never sees more), so a new bank with the same last four isn't caught.
  - **Approve approves only what it showed** (the Zelle and the bank's last four): if
    either changed since the page loaded, nothing is approved.
  - **Mark sent on the owner face waits for an approved Zelle** too, as on Money and Needs
    you ("Approve their Zelle to mark it sent"). With no Zelle on file it stays, for pay
    sent another way; recording it as Zelle then says "no Zelle on file" and points to
    Paid outside the app.
  - **Any admin can now change an owner's Zelle** (before, only a super admin); it waits
    for Approve. An owner's own change still emails the team and every Owner, and the
    email now says payouts wait for KOS's check.
  - **A bank change from Stripe isn't logged or alerted on its own.** It shows as waiting
    on the owner face ("· waiting for approval") and in Needs you; if released pay was
    waiting for it, the morning run's alert says why nothing went.
  - **Nothing was approved or released by 0099.** The trial's Stripe-ready "Test Owner"
    and every Zelle on file wait for Approve, and every trip boat's pay for a Release.
  - **"Approve {owner}'s payout details"** is always a Now row in Needs you; Release rows
    are due by the end of the payout day, like Zelle's.
  - **Money > To pay:** "Going automatically" is now **Released** (only what a super
    admin released), and direct deposit for trips not over yet isn't listed. **To
    release** sits under Send by Zelle, and counts in the To pay pill's total.
  - **The owner's words:** a charter not released reads "To be released · Paid to your
    bank once KOS releases it", and a Zelle "KOS sends it by Zelle once it releases it".
    Earnings' next payout counts only released charters, so a Zelle owner never sees a
    next payout day.
  - **Commission is a share of the trip price**: what the guest pays before tax, the
    service fee included; on a cancelled trip, what was kept, less tax. Every commission
    row written before 0099, estimates included, keeps its old basis (KOS keeps): Aidan's
    "commissions already calculated keep their old basis". On the trial that's one
    cancelled row. Those older rows say "of what KOS keeps", to the broker too.
  - **Brokers' rates weren't changed.** They now mean a share of the trip price (about
    10%, per broker). The trial's only rate is 10% on a team record that earns nothing.
    Check each real broker's rate when they're added.
  - **A trip that loses money still pays the broker their share of the price** (before,
    a share of KOS keeps came to $0 on a loss).
  - Release and Approve use `payout:manage`, the super admins' existing permission.
- **From the clean-up after the people and roles plan (2026-11-10).** Committed as
  8e908f4f, and 0100 is applied to the trial. Each is done the way described until you
  say otherwise:
  - **0100 drops what SCHEMA-REVIEW left as your call:** the `review` table and the boat
    ratings, the captain profile's wish-list fields, and `user.terms_accepted_at` and
    `privacy_policy_accepted_at`, on your "get rid of ... any schema". All were empty on
    the trial. On prod (at the cutover) it stops if any of them holds data. Each can
    come back in one migration.
  - **Terms acceptance is recorded now (2026-11-10, 0101, committed b16e4a48 and
    applied to the trial).** Each trip keeps when the guest agreed, by which login, which terms
    and the IP and browser (SCHEMA-REVIEW 4.9, BUSINESS-RULES 8.7). Calls made, each
    done this way until you say otherwise:
    - **Once per trip, at the first commit:** request to book, Instant Book, or the
      first payment on a trip staff set up. Later payments don't ask, and a change to
      the terms doesn't ask again on a trip already agreed (it keeps the terms it was
      booked under). Trips from before keep nothing, so their guest ticks at their next
      payment.
    - **The booking page has a tick now** ("I agree to the Terms of Service and
      Cancellation Policy"); it had none. The trip page's Pay shows it only while the
      trip has no acceptance, and the phone's Pay now goes to it.
    - **The version is the terms page's effective date** (`TERMS_VERSION` =
      `2025-05-22` in `shared/domain/terms.ts`; the page shows it from there). Change
      both together when the terms change. The cancellation page carries the same date
      today but isn't versioned on its own.
    - **Questions from the website forms aren't recorded:** they're not bookings, and
      the forms already require the tick.
    - **No evidence is sent to Stripe by the app;** there's no dispute-evidence code.
      An open dispute's team alert carries "Terms accepted" (time, terms, IP) for the
      reply in the Dashboard. Sending it through the API is a later step if you want it.
    - **Payments staff record** (Zelle, cash) don't ask for the tick.
  - **Kept on purpose:** the old-URL redirect pages
    (`/admin/customers`, `/admin/bookings`, `/admin/users`, `/profile/bookings` and the
    like, for links in old emails), the history docs, the one-off scripts, and columns
    that are written but never shown (who released, verified or set something).
  - **33 props no screen passed are gone, and nothing on screen changed** (every screen
    used the default), among them GlassPage's background photo and the admin table's
    loading state. Adding one back is a small change when a screen needs it.
  - **Unused shadcn parts are gone** (dropdown submenus, radio and checkbox items, the
    command dialog, card footers and others); re-adding one is a copy from shadcn.
  - **Vercel has names nothing reads:** `ADMIN_PHONE_NUMBER`,
    `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (Google sign-in
    reads `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`), `NEXT_PUBLIC_API_URL`,
    `NEXT_PUBLIC_GOOGLE_MAPS_ID`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_LIVE_PUBLISHABLE_KEY`
    and `XAI_API_KEY`. Delete them from Vercel wherever they are set (Production has
    four: `NEXT_PUBLIC_API_URL`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_LIVE_PUBLISHABLE_KEY`,
    `XAI_API_KEY`; APP-STATE 16.3 step 11).
- **Smaller ones from wave 5** (each built the way described, until you say otherwise):
  - Should an owner's own calendar read "Waiting on you" for their asks, instead of
    "Owner asked"?
  - Should a no's escalation also add a line to the trip's timeline? Its "4 working
    hours" count 9 AM to 6 PM Eastern, every day, weekends included.

---

## 1. Next: try the rebuild, then move prod over

The rebuild is complete on `dev` and runs on dev.kosyachts.com, but Aidan and Luke
haven't walked all of it yet, and prod still runs the old app. The full cutover steps
are in APP-STATE section 16 and SCHEMA section 13.

### Try the new screens
- **The walk-through is `docs/TRIAL-GUIDE.md`:** how to run it, sign in, and what to try
  on each page.
- **The smoke pass**, in Stripe test mode on `dev`. A quote from creation to paid and
  confirmed and one Instant Book passed on 2026-12-18 (APP-STATE 16.1). Left: one Zelle
  payment.
- Then try the rest: Today and the bell, search, People and the owner face, Money,
  Settings, Trips and the lead face, Reply, the trip page and its money card, Cancel and
  refund, Calendar and Find a free boat, the captain picker, the Boats list and the boat
  page, New boat and Set owner, the guest's trips, owner confirmation (ask an owner on a
  test account, answer by the link and in the portal), the owner portal, the broker
  portal. Waves 1 to 5's lists of what to look at closely are below.

### Before the cutover
The order, who does what, and what is and isn't built are in APP-STATE 16.1 to 16.3.
What's left to build or do:
- **Check in Vercel that Fluid compute is on and that Production's `DATABASE_URL` is the
  `-pooler` host** (the new app keeps a connection pool; the old one didn't). `dev`
  itself is pushed and builds on Vercel on every push (APP-STATE 16.1). Also call one
  cron on the dev site with the secret (APP-STATE 16.3 step 4).
- **The rest of the rehearsal on a copy of production** (APP-STATE 16.4). The chain
  passed on an untouched copy on 2026-12-18 (APP-STATE 16.1). Left: the read-through
  with Luke, the click-through on a kept copy with one local run of `tick` and `daily`,
  and the way back practised on a copy of production. `neon branches restore` has run
  once, on a copy of the dev base (2026-12-18), and never on a copy of production.
- **Direct deposit end to end**, the one case left of the payment test pass (APP-STATE
  16.3 step 10).
- **If decided:** the old "New inquiry" wording for KOSi, a guard on owner statements,
  an export for 0094's columns. None is built.
- **Small fixes, where they aren't in already:** hide the KOS Club credit lines, the
  15-minute time picker production has, the "Reserved for 9:59" badge.
- **`npm run db:rehearse -- --fixtures` fails** (Waiting on Aidan). It doesn't block the
  night, but the fixture cases aren't guarding 0087 until it's fixed.
- **The live Stripe webhook's events.** Stripe only sends the events a webhook is
  subscribed to. Stripe Dashboard (live mode) → Developers → Webhooks → the endpoint
  `https://www.kosyachts.com/api/webhook/stripe` (exact URL: the apex domain redirects,
  and Stripe counts a redirect as a failed delivery) → **Edit destination** → events:
  - `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
    `checkout.session.async_payment_failed`, `checkout.session.expired`
  - `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed`
  - `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`
  - Remove the six `payment_intent.*` events; the app doesn't use them.

  As read on 2026-12-18 the endpoint has the first line's four and the six
  `payment_intent.*`; the other seven are to add. Do it on the night, after the promote
  (APP-STATE 16.3 step 12 says why).

  The Connect endpoint (connected accounts) needs `account.updated`,
  `account.application.deauthorized` and `payout.failed`. There is none yet: make it
  the day before the night.
- **The payment method configuration.** In Stripe, create one with card, Apple Pay,
  Google Pay and US bank debit, and Affirm and Klarna off (Luke #13). Put its id in
  `STRIPE_PAYMENT_METHOD_CONFIGURATION` in Vercel. **Done on 2026-12-18**, in live mode
  for Production and in test mode for the dev site (APP-STATE 16.3 step 12).
- **Twilio.** There was no number to point (see "Texts" at the top).
- **Vercel production settings.** `ADMIN_ALERT_EMAIL`. `REQUIRE_ADMIN_2FA` is never set
  (two-factor sign-in was removed). Turn off auto-assigning production domains, so the
  merged build waits to be promoted.
- **Words guests read that disagree with the rules (Luke, then the lawyer).** Found by
  the 2026-12-18 sweep. The pages are left as they are until Luke picks the wording; the
  terms and cancellation pages go to the lawyer with the fee (section 3).
  - Terms of service and cancellation policy: "only confirmed once full payment is
    received". The rules (BUSINESS-RULES 6.3) and the app confirm once the deposit is
    paid, the owner has agreed and a captain is in, with the balance still due.
  - FAQ: "a full refund under our weather policy". The terms say a refund for weather
    is at our discretion (rules 9.1 and 9.4). The FAQ's text also goes to search
    engines.
  - FAQ: "Every package is either all in (…) or plus gratuity". Rule 4.3 and every boat page
    say gratuity is never part of the price.
  - Boat pages show the boat's cancellation choice as a promise ("Flexible: full refund
    up to 24 hours before"). Rule 9.1 calls it a guide; KOS decides each refund. Add a
    line under it, and reword the owner's form ("Guests see this before they book").
  - List your boat: "Captain it yourself with a USCG license, use your own captain, or
    have us provide one". Rule 1.1 says a KOS captain runs every trip. Luke's call (with
    #10), and the listing form's "I captain it myself" and "I have my own captain"
    choices go with it.
  - Privacy policy: its list of who gets guests' details leaves out boat owners (they get
    the guest's name, email and phone, rule 11.5) and the AI assistant staff use. It
    also has no effective date, though it promises one.

### After the cutover
- **Boats to their real owners.** 223 of 229 dev boats sit under KOS's own record
  (counted 2026-12-19). With Luke's list, staff move each one on the owner's face
  (`/admin/people/owners/[id]`): "Move boats here", then "It was filed under the wrong
  owner". PORTALS wave 3's Set owner sheet does it with the nets in one save.
- **Regions.** Boats with no region are off the site (43 on dev). Staff set each one in
  the boat form.
- **Owner nets.** Only 4 of 548 dev rates have one. Without a net, a boat KOS manages for
  another owner can't be quoted or Instant Booked until staff set its owner pay by hand.
- **There is no release B (2026-12-13).** 0088 to 0107 run on the cutover night, after
  the branch kept at 0087. What "a week of old tables to compare against" was is that
  branch, `at-0087-<date>`: `npm run db:rehearse -- --report <ENV_NAME>` runs the report
  on it any time. Keep it and `pre-rebuild-<date>`, and the pre-drop fix's export file.
- **The first week.** Watch `daily` and `owner-payouts` in Settings > Automations; read
  `npm run db:rehearse -- --checks PROD_DATABASE_URL` the day before the 1st (owner
  statements); set up error monitoring; decide on one small real payment and refund.

### Left open by wave 0 (2026-10-26)
- **Trip 1005's live test on `dev`.** Nothing calls the crons locally, so:
  - Call `/api/cron/tick` twice between 9 AM Mon Oct 26 and 9 AM Wed Oct 28 (Eastern).
    The not-confirmed alert should show `redirected`, then `duplicate`.
  - Call `/api/cron/owner-payouts` on Thu Oct 29, 11 AM Eastern or later. It should
    release the $3,913 in Stripe test mode and email `owner.paid` to the test inbox.
- **Trips stuck at Reserved, at the cutover.** Since wave 0 a payment confirms a trip
  whose boats all have the owner's OK and a captain. A trip that was already Reserved
  that way stays stuck until staff touch an OK or a captain. `dev` has none. On
  prod, after the cutover, re-save one owner OK on each trip the checks list under
  "Trips stuck at Reserved" (`npm run db:rehearse -- --checks PROD_DATABASE_URL`,
  APP-STATE 16.5 step 23). It is this query:

  ```sql
  SELECT t.number FROM trip t
  JOIN trip_boat tb ON tb.trip_id = t.id AND tb.removed_at IS NULL
  WHERE t.stage = 'RESERVED'
  GROUP BY t.id, t.number
  HAVING bool_and(tb.owner_confirmed_at IS NOT NULL AND tb.captain_user_id IS NOT NULL);
  ```

### Left open by wave 1 (2026-10-26)
- **Look at the new screens in a browser** at 1280px, `md` and phone width. The UI pass
  (2026-10-28) opened every admin, broker and owner page at 1440 and 375; the points
  below weren't each ticked off. Look closely at:
  - the top bar: one row at `lg`, two rows from `md` to `lg`, and the menu sheet on a
    phone
  - the Dashboard's Upcoming trips rows at 1280, whose chips may wrap
  - People's filter pills
  - the search bar's Searching row
  - the admin error page
  - the Settings tabs, which scroll sideways on a phone
  - turning a region off and on: the pickers should change at once

### Left open by wave 2 (2026-10-26)
- **Look at the new screens in a browser** at 1280px, `md` and phone width. The UI pass
  (2026-10-28) opened every admin, broker and owner page at 1440 and 375; the points
  below weren't each ticked off. Look closely at:
  - Trips: the Next column's chips at 1280, the filters, and the one-sentence empty
    lanes
  - the lead face: no money card without a budget, and Free boats in 2 columns
  - the trip page: two columns from 1280px, one below with the money card first, the
    card folded on a phone, and the reply box docked on a phone
  - the owner line: the countdown, and the fleet's "No OK needed"
  - the composer below `lg`, where the bottom bar holds the one gold button
  - Calendar at 1280 and `md`, with Find on, and the phone's list by day
  - the captain picker
  - Cancel and refund, with the owners' pay fields
- **Two KOS fleet trip boats on `dev` carry owner pay.** The money rules ignore it
  for the fleet. Clear it in a data fix.
- **Docs still to update:** BUSINESS-RULES 2.6 and 15.2, and DATA-MODEL (the money
  diagram and its table), still say "KOS revenue" and "What KOS keeps" (PORTALS 12.6).
- **Two vitest runs in the same tree at once** can fail with ENOENT, since each removes
  `coverage/.tmp`. Run `npm test` on its own.

### Left open by wave 3 (2026-10-27)
- **Look at the new screens in a browser** at 1280px, `md` and phone width. The UI pass
  (2026-10-28) opened every admin, broker and owner page at 1440 and 375; the points
  below weren't each ticked off. Look closely at:
  - the boat page's columns at 1280, and one column below
  - drag-to-block on the calendar, and the phone's compact month grid
  - the photos dialog with drag to reorder
  - Fill nets
  - the New boat sheet, and the Set owner sheet opened from Change
  - the Boats list's filters
- **Docs still to update:** BUSINESS-RULES has how an owner answers (6.3, 11.4, 11.5,
  since wave 4; every booking since 2026-11-10). The rest of PORTALS 12.6 isn't in yet: the
  Request to book row in §5, the Requested row in §6, 6.7, 10.1, 11.2, §14's owner and
  captain messages, and §16 (the answer window, the fleet share, the cleaning fee).
- **How 0091 would reach prod** (PORTALS 13.2): settled 2026-12-13. The cutover is one
  night, and 0088 to 0107 run in it (APP-STATE section 16).

### Left open by wave 4 (2026-10-27)
- **Try an ask end to end.** Nobody has outside the database tests. Off production the
  owner's email lands in Resend's test inbox, so the link can be opened from there: the
  ask, a yes by link, a no with Block these dates, and no answer (which needs the tick to
  run). A real text needs `ALLOW_REAL_SMS=1`, which lets texts reach real guests too, so
  try that only on a throwaway copy where every phone is yours.
- **Look at the new screens in a browser** at 1280px, `md` and phone width. The UI pass
  (2026-10-28) opened every admin, broker and owner page at 1440 and 375; the points
  below weren't each ticked off. Look closely at:
  - the owner line's wrapping, and the Offer another boat dialog
  - the composer's "I already have the owner's OK" tick on the phone's bottom bar
  - Overview's request cards on a phone, and the outlook's sideways scroll
  - the charter page, including an ask on a booked charter (no Block these dates)
  - `/o/[token]` on a phone, and the glass invite page with the sign-in form inside it
  - the owner boat page's calendar, and its Listing tab
- **The charter page's "Time changed" and booked-date lines** aren't shown. What
  happened is worked out from the answer and the stage.
- **Edge cases, low priority:**
  - An owner who said no with Block these dates and then says yes gets "That date was
    taken in the meantime", because their own block refuses the hold. Staff are alerted
    and can answer for them.
  - On a Requested trip with several Ask boats, one owner's yes holds the whole trip
    again. A slot that lapsed on another boat can turn that yes into "date taken".
  - An owner who knows a never-asked trip boat's id can open its charter page.

### Left open by wave 5 (2026-10-27)
- **Look at the new screens in a browser:** done by the UI pass (2026-10-28) at 1440 and
  375 for every admin, broker and owner page, except what needs data the trial DB
  doesn't have (see the UI pass's list below) and the statement download.
- **Try with the real services:**
  - a policy upload against the real ImageKit account. Nobody has confirmed it allows
    private files and signed links.
  - a guest refund's Mark sent, whose email lands in Resend's test inbox
- **Not built, in no wave yet:**
  - To collect's Last reminder, Bank payments clearing, and Paid but the dates were taken
    (PORTALS 13.3)
  - Stripe balance short as a daily bell row (10.1 row 33). It's only To pay's problem
    row.
  - a rate or amount for one trip (PORTALS 8.3)
  - Download statement on the admin's owner face
  - Tell KOS as a Needs you row. The answer link's Tell KOS has no rate limit.
- **Before real data** (only matters with prod's history):
  - A trip booked before 0093 and assigned to a broker gets its commission row, or has
    it locked, on its next stage move. A trip already Completed or Cancelled never moves
    again, so its commission stays an Estimate or is never written, and can't be paid in
    the app. The Report and CSV count no commission for a trip with no row.
  - The first production run of `close-stale-leads` closes every old New or Replied lead
    at once. That's intended.
  - A policy uploaded before wave 5 is still a public ImageKit file.
- **Small leftovers:**
  - Mark paid's date picker has no maximum. The server refuses a future day with a
    message.
  - In Open as owner, a policy upload reaches ImageKit before the save is refused,
    leaving a private file nothing points to.
  - Once the year turns, an earlier month's payroll list stops showing its paid lines.
  - 0093's header comment says it's safe to run again, but its `ADD COLUMN`s have no
    `IF NOT EXISTS`. It's applied, so it was left alone.

### Left open by the UI pass (2026-10-28)
- **Not seen with data,** because the trial DB has none: Send to guest in its quote and
  balance modes, the price editor with two boats, broker Earnings and Commissions with
  lines, an owner's open requests and flags, and the answer link with a live token. Each
  was checked in the code.
- **Cleanup:** about 170 buttons still pass classes the new button sizes made
  redundant (`border-0`, `rounded-full px-5 font-semibold`). Harmless; strip them in one
  pass. A few still spell pill buttons as class strings (Trip details, the price
  editor's Save and Cancel).
- **tailwind-merge 2.6** doesn't know Tailwind v4's `w-(--x)`, so `cn()` keeps both
  widths and the old one wins. Pickers use `w-[var(--…)]` until it's upgraded to v3 in
  a change of its own.
- **Marketing contacts keep their ⋯ column,** against the list rule. The person page's
  Marketing email row has Unsubscribe too since 2026-12-23, but the Marketing level's
  Mailing list rows don't open person pages, so the column is their only one. Drop it only
  with another way in for them.
- **Make a captain:** "USCG licensed" sits in its own bordered box, the notes use their
  placeholder as a label, and both Make dialogs say "ACTIVE" in capitals. (License
  expiry is a `DatePicker` with "Leave blank" since 2026-10-30.)
- **Earnings > By month:** the current month's bar is gold ("Sailed") even when its
  money is only booked ahead.
- **Where things live:** `TimelineEntry` (features/inquiries) and `Assignee` /
  `ContactLine` (features/trips/components/shared) are used by trips, leads and people.
  The composer's When and who could reuse the calendar's `SlotFields` pieces.
- **EditRow** has no supported way to show a save error in the row's own Field;
  `PayoutSetupCard` returns an empty error and shows its own (commented there).
- **The blog editor's** publish date is a `DateTimePicker` since 2026-10-30, which
  keeps a stored minute that isn't on the half hour and has "Use now".
- **The price editor's** "Total now" row sits between the fee and New total. Move it
  under New total if it reads like a sum.
- **On a phone the top bar** shows the menu button before the portal name, while the
  keyboard reaches the name first.

### Left open by the People and sign-in pass (2026-10-30)
- **A broker's Zelle contact: done** on 2026-11-06. A super admin sets it on the broker's
  Broker panel, Mark paid names it, and the broker's Earnings shows it.
- **A broker with no login can't be retired: done** on 2026-11-06. Its ⋯ has Deactivate
  and Reactivate (super admins), and Delete broker with no commissions and no clients.
- **Code nothing uses any more: done.** The owed and paid totals went on 2026-11-06 (the
  Broker panel reads its own, `loadBrokerPanel`), and `PersonRoleChips`' `trailing` slot
  in the clean-up of 2026-11-10.
- **A number in a guest's header,** if you later want the empty middle of the person
  header filled (trips, or booked value). Left empty on purpose for now; the trips are
  one click away in the Activity panel.
- **Small calls, built as described:**
  - Details' First contact row sits after the editable rows (Name, Email, Phone, More
    about them), not right after Name as the spec had it. A one-line move.
  - On Broker rates each broker's name looked secondary: gone on 2026-11-06, when the
    list became read-only rows with the name first.
- **The rest of SCHEMA-REVIEW 4.5 (contact details that drift).** The email is done
  (trip emails follow a confirmed new email). Still copied once, at linking, and never
  again:
  - **The name.** A guest who renames themselves in their profile keeps the old name on
    their guest record (trips, emails). Plan: copy it at once.
  - **The phone.** Copy it only once it's verified, never an unverified one (a phone-only
    inquiry attaches to the guest with that phone, so an unverified copy could pull in
    someone else's bookings).
  - **Brokers with a login.** Read their name, email and phone through the login. Today
    a renamed team broker keeps the old name on trips and commissions, and the broker
    form refuses the edit ("change it on the login").
- **An email clash is sorted out by hand.** When a guest's new login email is already on
  another guest record, their Activity says so and the Email row is amber, but there's
  no merge tool. Staff change or clear the other record's email (if that one has a login
  with a confirmed email, it can only take that email, and its own next sign-in does
  that), and the guest's next sign-in copies theirs. Not seen with data (no trial guest
  has one).
- **Not seen with data:** the Owners pill's "+N more" and "Invited" People cells (no
  trial owner has more than 2 people or only an invite). Checked in the code.
- **Not run:** the phone sign-up proof's spend has no Postgres test; it was tested
  against an in-memory table with a primary key. (`test/db/people-list.test.ts` runs in
  the full DB suite now.)
- **Sign-in leftovers:**
  - Someone who signed up by text and later confirms their email from outside (an
    email-code sign-in, an email-change link in another browser, a password reset)
    loses texted-code sign-in. Profile has no "verify my phone again" step. In the trial this mostly hits
    the 103 old-app accounts with a verified phone and an unconfirmed email.
  - Accepting an owner invite also turns the phone off on a first email confirmation.
    The reviewer judged it unnecessary (accepting always happens signed in as the
    invited email), so it only costs a genuine phone sign-up owner their texted sign-in.
    Dropping it is one `.set()` in `acceptInvite`.
  - Confirm by code (AUTH-2, built 2026-10-30): the sign-up form's code step wasn't seen
    in a browser (the check pane is signed in, and `/sign-up` sends a signed-in visitor
    on to their own area); it was read in the code and the server half is unit-tested.
    On a phone, profile's code step sits in the email row's column, so it stops short of
    the pencil's column on the right.

### Left open by signing in (2026-11-06)
- **Nobody has tried it in a browser.** Unit tests and four database tests cover it:
  signing in as every role, the set-up and password emails, and the code limits.
  `docs/TRIAL-GUIDE.md` section 6 walks through it.
- **"Never signed in" can come back for a code-only login: closed** on 2026-11-06
  (0096, trial only). `user.first_signed_in_at` records the first sign-in, any way in,
  and nothing clears it, so a guest whose confirmed email or phone is changed and whose
  sessions are gone (sign-out, a reset, deactivation, Better Auth deleting an expired
  one) still reads as signed in. The daily clean-up was never the cause: it keeps each
  person's newest session. No screen shows the date; for logins from before 0096 it's
  a guess (their first session, else when the login was made).
- **A captain with no captain profile** is sent to the Captain dashboard by sign-in, the
  menus and the 403 page's button, and that page sends them on to `/profile`. Every
  captain on the trial has a profile; the role and the profile are made together.
  Knowing it at sign-in needs one more read per session (`customSession` in
  `auth.ts`). Accepted on 2026-11-06: Stop being a captain removes the role with the
  profile, so it makes no new cases.
- **Asking for codes can lock an address out for 10 minutes.** Anyone can ask for 3
  sign-in codes to someone else's address; that address then gets no more for 10
  minutes (its owner does get those 3 emails). A confirm-email code asked for signed
  out, or as someone else, isn't counted.
- **Can't be tried on the trial:**
  - a deactivated person signing in with Google. Only the words for Better Auth's
    `?error=BANNED_USER` are tested; try it once by hand where Google sign-in works.
  - text codes: their "Send a new code", the per-number limit, and a deactivated
    person's text sign-in. Texts are off without `ALLOW_REAL_SMS=1`.
  - a Manager, or a member of only KOS fleet's own account: the trial has neither. The
    database test covers both.
- **Small leftovers:**
  - The iPhone app still says "suspended" for a deactivated login. Its words are the
    iPhone session's; the server's code, `BANNED_USER`, didn't change.
  - The emailOTP plugin's own rate limit (`rateLimit: { window: 10 * 60, max: 3 }` in
    `auth.ts`) does nothing now: `customRules` sets every path it covers that's still
    on. Remove it.

### Left open by adding brokers, captains and crew (2026-11-06)
- **Not tried by Aidan or Luke yet.** `docs/TRIAL-GUIDE.md` section 6, steps 14 to 20,
  walks through it: adding a broker and their email, the Broker panel, Make a captain
  with a name only then Stop, the crew page, deleting a test guest, and a broker record
  with no login.
- **The trial clean-up hasn't run.** `database/scripts/clear-trial-test-data.ts` waits
  for the review; then APP-STATE section 13's counts change.
- **A deactivated broker still earns** on trips still assigned to them, when those trips
  sync: commission and assignee reads have no ban check. Decided: no change; the
  Deactivate dialog lists their open trips so the team can reassign them.
- **No page shows a delete.** Each delete writes one `person.deleted` on whoever did it
  (name only), but a person's Activity reads only a login's own access and details
  lines (`LOGIN_EVENT_TYPES` in `features/history/queries/events.reads.ts`). Adding the
  type there would show "Deleted {name}" on the admin's own page. Show it, or keep it
  for the record only?
- **A Quoted trip that loses its captain** to Stop being a captain gets no Needs you row:
  "No captain" shows only for booked trips within 7 days.
- **Make a captain and Make crew write with `db`, outside a transaction** (the kept
  services); only Stop writes the profiles inside its use case
  (`features/profiles/queries/profiles.writes.ts`).
- **Still open from before:** L4 (Waiting on Aidan, a broker made an admin), a broker
  fixing a client's typo, SCHEMA-REVIEW 4.2 (with the money work), dropping the profile
  status columns (SCHEMA-REVIEW 4.6) and `trip_boat_crew.user_id` RESTRICT (4.7).

### Left open by messaging (2026-11-07)
Messages on a trip between its guest and the KOS team, with the trip's updates in the
thread and an email when something waits (`docs/PORTALS.md` 3.6, ARCHITECTURE 7.1).
- **Not tried by Aidan or Luke yet.** `docs/TRIAL-GUIDE.md` section 7.
- **Realtime isn't on yet.** It needs Postgres 18 (until then an open thread or list
  reads its messages again every 8 seconds, and the unread counts every minute). Once the trial is on a Postgres 18 project: `neon realtime enable` on it,
  then its URL and secret in `.env.local`. Before prod: Realtime on prod's Postgres 18
  project, the site's origins in `--allowed-origin` (16 at most, exact, so Vercel preview
  URLs can't all be listed), and `NEON_REALTIME_URL` and `NEON_REALTIME_SECRET` on
  Vercel.
- **Later, each its own decision:**
  - **A captain's thread with the guest** ("I'm your captain for today"), landing in the
    guest's Messages with an email. A conversation belongs to a trip, so it's a `kind`
    column and a unique (`trip_id`, `kind`) (SCHEMA §14).
  - **Owners** joining a trip's conversation.
  - **Texts** for the nudge, only to guests who agreed to texts (rule 14.1).
  - **The iPhone app.** `/api/v1` has no messages yet. Its doors would be `getThread`,
    `getInbox` and `sendMessage` on the guest's side over its bearer session, and
    Realtime's client on React Native (the React hook isn't confirmed there).
  - **Attachments**, editing or deleting a message, and typing indicators.
- **Smaller ones, each built the way described until you say otherwise:**
  - Updates email the guest too, as messages do: a quote or a payment can bring both its
    own email and, if the trip page isn't opened within 10 minutes, "You have a new
    message about your trip".
  - The team's Messages lists a trip once someone has written on it; a trip with only
    updates isn't there.
  - "Tell the guest" unticked (a cancel, or a booked trip's new price) means the guest
    hears nothing: no email, and no update line in the thread either.
  - A payment recorded by mistake and then corrected leaves both lines in the guest's
    thread, "Payment received" and then "Payment removed: … (recorded by mistake)", and
    can bring a "new message" email: lines are never edited or deleted.
  - Each Messages list shows the newest 100 conversations (no pager); older ones stay on
    their trips' pages.
  - The trip page keeps its email and text Reply box on the Timeline beside Messages:
    Reply still emails or texts the guest; Messages writes in the app.
  - A broker never reads another broker's messages: on a trip a super admin moves from
    one broker to another, the new one doesn't see what the old one wrote, but sees the
    guest's replies to it.
  - A thread shows its newest 200 lines; older ones aren't shown (no "Show earlier" yet).
  - Someone who loses a trip (a broker it's taken from) keeps an open page's live updates
    for up to a minute (the next renewal refuses them).
  - Realtime is a beta: its SDK (pinned at 0.2.0) and protocol may change, and pricing
    after the beta isn't known.

### Check on prod after the cutover
Wave 0's proof ran every job and the webhook on `dev`, in Stripe test mode, by hand
(APP-STATE section 9). These parts only production can show:
- **The crons fire on their own.** Vercel runs them only on production. Look for a
  `job_run` row from each job on its schedule: `tick` every 15 minutes, `daily` at 13:00
  UTC, `owner-payouts` at 15:00 UTC, `calendar-sync` hourly, `marketing-sync` hourly at
  :30.
- **The live webhooks.** Only signed test events were tried, and a test deployment
  ignores live-mode events. Check that a live event is processed once, on both the
  platform endpoint and the Connect one (`account.updated`, `payout.failed`).
- **Team alerts reach real inboxes.** Off production the assigned staff member's copy
  went to the test inbox, and `ADMIN_ALERT_EMAIL` wasn't set. On prod, with it set,
  check that one alert reaches both.
- **Texts.** None was due during the proof, and off production texts are skipped. Check
  one real reminder text and one STOP.
- **The first real payout.** Only a Stripe test-mode payout ran, fully covered by the
  owner's held share. Check the first live direct deposit goes out on the local day
  after its trip, and the first time the run makes up a gap from KOS's balance.
- **The first payment that confirms a trip.** The guest should get the confirmation and
  a receipt that says "Your trip is confirmed."

---

## 2. Do soon (small, you can do most of these yourself)

### The test-mode webhook that pointed at the live site (done 2026-12-18)
Stripe has two separate worlds: **test mode** (fake cards, fake money, for trying things)
and **live mode** (real customers). Each has its own webhooks. Test mode had a webhook
that sent to `www.kosyachts.com`, so every test payment was also reported to the live
site. It was deleted on 2026-12-18. Test mode now has one endpoint, for the dev site
(APP-STATE 16.1), so test payments made there are recorded.

**For testing locally:** the Stripe CLI is the tool:

```bash
stripe listen --forward-to localhost:3000/api/webhook/stripe
```

It forwards test events to your own computer instead.

### Disconnect the old `kostest` Vercel project
Every commit shows a red ✗ from "Vercel – kostest". It's a second Vercel project
connected to this repo, in a different Vercel account from production:

- **Production:** `kos-yachts` in the `kos-team` team
  (`vercel.com/kos-team/kos-yachts`).
- **kostest:** in a Vercel account or team called **`kosyachts`**
  (`vercel.com/kosyachts/kostest`, found from older commits' status links). It's
  probably a separate Vercel login, e.g. one made with a kosyachts.com email, so it
  doesn't show up in the account you normally use.

It fails because `vercel.json` runs crons every 15 minutes and every hour, and Hobby
accounts only allow daily cron jobs. Production is unaffected.

To remove it, sign in to Vercel as the `kosyachts` account (try each email you might
have used, or "Continue with GitHub") → `kostest` → Settings → Delete Project. Don't
uninstall the Vercel GitHub app for the repo: production deploys use it too.

### Production data
- **Boat map pins:** re-enter any that the old editor wiped. To find them, run
  `SELECT name, updated_at FROM boat WHERE active AND location IS NULL;` on production.
  A boat's region comes from its location, so this matters more now.
- **Sign-in check:** sign in once on the live site and try "Continue with Google".
- **Commissions backup:** decide whether to keep or delete the Oct 2 backup of the
  removed commissions code. It's in a temporary folder, and a restart can wipe it.

---

## 3. Stripe follow-ups

### The service fee: the lawyer's sign-off
The old card fee (3.99% + $0.99, waived for Zelle) was a surcharge, and probably not
compliant. The rebuild replaced it with option 2 from the old list: **one flat 3.99%
"Service fee" on every trip, the same however the guest pays** (rules 4.1, 4.2). That
isn't a surcharge.

**Still open:** the lawyer should confirm the name, the wording, and showing the full
price up front. Some states and the EU require mandatory fees in the advertised price.

### Upgrade the Stripe library (v18 → v23)
We're on version 18 of Stripe's code library. Stripe releases a new major version roughly
every six months, and the current one is 23. A **breaking change** means some of our code
has to be adjusted, because names and options changed. Nothing is broken today: Stripe
keeps old versions working. But security fixes and new features land on the newer ones.

What changes for us:

- **Some field names** are different.
- **Node.js version:** Node 20 or newer is required.
- **Webhook:** our webhook has to be moved to the new version in step.

Checkout already takes its payment methods from a payment method configuration, which
is the newer way. Roughly a day, with a test pass in Stripe test mode. Best done after
the cutover settles.

### Use Stripe's restricted keys
Stripe now recommends "restricted" API keys (starting with `rk_`) that can only do what
the app needs, instead of the all-powerful secret key. If a key ever leaked, the damage
would be limited. It's a settings change in Stripe plus updating Vercel's environment
variables.

---

## 4. Security and abuse protection
- **Rate limits that hold across servers.** The public inquiry forms, checking a texted
  code and finishing a phone sign-up are limited in each server's memory, so the limit
  doesn't survive across Vercel's servers. (Sending a code, by email or text, and
  passwords are limited in the database; texted codes moved there on 2026-11-06.)
- **SMS countries:** restrict texted codes to the countries we serve. That stops SMS
  fraud running up the Twilio bill.
- **A real captcha** (Cloudflare Turnstile) on sign-up and the inquiry forms. (The
  sign-in page's untrue "protected by reCAPTCHA" line is gone.)
- **Content Security Policy** header.
- **Uploads from the dev site and laptops land in the same folders as the live site's
  photos.** Give the trial its own ImageKit account, or put a folder prefix on uploads
  outside production (`features/media/upload.data.ts`, and `insuranceFolder` in
  `features/media/domain/insurance-file.ts` with it). Until then, upload only test
  files there (WORKING-TOGETHER says so).
- **Update the packages `npm audit` names** (seen 2026-12-24): better-auth 1.7.7 to the newest
  1.7 (the fault is in its phone-number sign-in, which this app doesn't use), and axios and
  es-toolkit, which come with ImageKit and the charts. A change of its own: run the sign-in
  tests and sign in once with a code after it.

## 5. Accounts and staff (Better Auth)
- **Two-factor for brokers (AUTH-8): closed.** Two-factor sign-in was removed for
  everyone on 2026-11-02 (Luke: not required for anyone).
- **Retire the old "status" field.** Deactivating (a Better Auth ban) is live on the
  person's page. The staff pickers still also check the old `user.status`, which nothing
  can change any more. Turn any non-ACTIVE statuses into bans with a migration, then
  drop the checks.
- **"Log in as this customer"** for support, with a log of every use. It has to be an
  app action: Better Auth's own impersonate endpoint is off for browsers since
  2026-10-30, so nobody can do it unlogged.
- **Audit log:** sign-ins. (Role changes, deactivations and reactivations, staff edits to
  a login's email, phone or name, payout-detail changes and every money action are
  already logged. Impersonation over HTTP is off.)
- **Customers can delete their own account** (privacy laws expect it).
- **Email verification for password sign-ups.** Booking or paying now needs a verified
  email, checked by an emailed code at that step. A password sign-up is still logged in
  at once, then asked for a code to confirm the email (it can say Later). The stricter
  option is Better Auth's `requireEmailVerification`:
  - **New sign-ups:** a "check your email" screen instead of a login; the code confirms
    the email and signs them in, back where they were.
  - **Duplicate emails:** the "email already exists" message becomes the same generic
    "check your email" (by design, so nobody can probe who has an account).
  - **Existing unconfirmed password users:** they must type a code at their next
    sign-in. Google, code and admin-invited accounts aren't affected.
  - **Clean-up:** remove never-confirmed accounts after about 7 days.

  Count affected users on production first:
  `SELECT count(*) FROM "user" u JOIN account a ON a.user_id = u.id AND a.provider_id = 'credential' WHERE NOT u.email_verified;`

  The confirm-link hole (AUTH-2) is closed separately: an email is confirmed only by a
  code typed while signed in as that account (Done, "Confirm by code").
- Optional: shorter login sessions for staff, passkeys.

## 6. Calendar and availability
- **Captain double-booking in the database.** It's checked by the app today, under a
  lock. A database rule would need the trip's stage on each boat row (ARCHITECTURE
  section 13, #19).
- **A captain clash and the confirm step.** Since wave 0, a payment leaves a trip at
  Reserved when its captain is on another trip at the same time. But the confirm step
  doesn't check clashes itself, so if staff record an owner's OK again before swapping
  the captain, the trip is confirmed with the captain still double-booked. And freeing
  the captain on the other trip doesn't confirm this one; only assigning a captain here
  does. A clash check inside the confirm step would close both.

## 7. Marketing email

**Done 2026-12-22** (on `dev`, APP-STATE 11, Marketing; no migration):
- Campaigns save as you type, retry a failed save and never send words the server
  doesn't have; what stops a send is listed with its fix beside it.
- Duplicate on every campaign; "Sent by" or "Scheduled by" on a sent or scheduled one,
  from the new `campaign.*` history lines; loading skeletons; an unnamed campaign reads
  "Untitled campaign".
- Cancel schedule asks first and goes through Resend's own delete (the hand-written
  cancel call is gone); Resend decides whether it is too late.
- A campaign's status follows Resend, not the clock: the hourly sync marks a schedule
  Sent once Resend says it went, or a draft again if it was cancelled there.
- A campaign email that bounces for good unsubscribes the person; an unsubscribe Resend
  reports on its own contact no longer holds a campaign until the hourly sync; Sync
  unsubscribes, once, catches any KOS missed.
- The Marketing level can unsubscribe someone and import a list that meets past guests
  and leads (marketing-email consent only; since 2026-12-23 an import changes nothing
  about people KOS already has).
- Off production, "Send to N recipients" counts only the test addresses that really get it.
- Every text to a guest or owner needs the text agreement; offers by text need their own
  (since 2026-12-24, BUSINESS-RULES 14.9).
- One tag style for campaign and blog statuses.

**Offers, done 2026-12-23** (BUSINESS-RULES 4.4 to 4.10; APP-STATE 11, Marketing).
Promo codes: Marketing > Offers, the code on the booking page and on a trip, the link
`/offer/CODE` and the slim line on the website. Live since that evening.

**Offers, left for later:**
- **Perks:** an offer that adds something (a free add-on) instead of money off.
- **Dates an offer can't be used for:** limits on the day a trip sails, for a quiet week
  or a holiday. Today only the day it's booked by is limited.
- **A code on a trip that later goes to a broker or a booking site.** The trip keeps it and
  staff see a warning. Decide whether it should come off, and whether the broker's
  commission counts it.

**Marketing email for everyone, done 2026-12-23** (rule 14.2; APP-STATE 11, Marketing; no
migration; live since that evening):
- Marketing email is on for everyone who gives KOS their email. One rule says who is left
  out, a line by each button says so, and the hourly sync keeps Resend's lists right.
- Add contacts (a single contact or a file) took the place of Import CSV, with Import as
  Unsubscribed for people who asked not to be emailed. Export contacts. Sync left the page.
- The news page has a form to join.
- Someone who is only on the mailing list isn't counted as a guest until they sign up, ask
  or book, and is then the same person, not a second one.
- Unsubscribe on the person page, and News and offers in the profile on by default.

**Campaigns with a code, a calendar with planned social posts, and results, done
2026-12-23** (rules 4.10, 14.6, 14.7 and 14.8; APP-STATE 11, Marketing; live since that evening). An offer in the
email, templates, a planned day, Resend's counts on the campaign, trips booked with the code,
and the welcome email (off until someone turns it on).

**Campaigns, left for later:**
- **Email only an offer's specific customers.** A campaign goes to everyone or one list, so
  an offer for specific customers can't go in one; staff send them the link.
- **Which links were clicked.** KOS keeps how many people clicked, not on what.
- **An Analytics page.** How many people used each code, what campaigns delivered, and their
  opens and clicks over time (Aidan, 2026-12-23, when the Overview went). The counts are
  already kept on each campaign and offer; clicks wait for Resend's click tracking (step 7
  below).
- **Texts in a campaign.** Built 2026-12-24 (BUSINESS-RULES 14.9). It waits for the Twilio
  steps under "Texts" at the top. Nobody on file has said yes to offers by text: the old
  site's box said "SMS updates". Whether those count is a lawyer's question. Until then the
  list starts empty, and an email can invite people to turn texts on in their profile.
- **Publishing social posts from KOS.** The calendar plans them and somebody posts them by
  hand. Sending them ourselves needs each network's approval and a business login for each.

**Before the first campaign:**
1. **The people who asked not to be emailed go in first.** Import that file (Add contacts >
   Import file) with Import as set to Unsubscribed, before the old list, so nobody on both
   gets a campaign. If the old list itself marks who unsubscribed, import it that way first
   too, and read the sheet before pressing the button. File details should name the right
   "Opt-out column", and the number should look right. If the sheet says "No opt-out column
   found", KOS found nobody marked and would unsubscribe **everyone** in the file, which
   staff can't undo. Fix the contacts it lists, then import the file again.
2. **Then the old list,** as people who already said yes.
3. **Keep the proof of the old yeses** (the forms, waivers and exports the list came from).
   Resend's own policy asks for an explicit yes from the people on a list, and the app
   doesn't record one for them: Add contacts asks nobody how or when they agreed.
4. **Check Resend by hand.** Its plan has to hold everyone: every guest becomes a contact
   there, roughly 450 to 900 an hour from the first sync after the release. While the
   account holds more contacts than its plan allows, Resend takes new contacts but refuses
   every campaign (the send says so). Never delete contacts in Resend to make room: KOS
   records each as that person's own unsubscribe. Then look at its
   "KOS · Everyone" list: the number should be close to Subscribed on the Mailing list, and
   nobody should be on it who shouldn't be.
5. The mailing address is filled in, and the lawyer has seen the rule (APP-STATE 16).
6. **Turn on open and click tracking** for the sending domain in Resend. Until then a
   campaign's open and click rates say tracking is off.

**Social accounts, to connect** (built 2026-12-24, rule 14.8). Aidan's or Luke's to do:
1. Make a Buffer account that holds only KOS's channels, and connect Instagram (a business or
   creator account), Facebook and TikTok there. Three channels are free.
2. Make an API key in Buffer (account:read, posts:read, posts:write, assets:read,
   assets:write), and set it as `BUFFER_API_KEY` in Vercel, Production only.
3. Schedule one real photo post, and check that it went out once, on the right account.

**Idea Studio and the KOS Agent, to settle** (built 2026-12-24, rule 14.10)
- The newest model needs the Anthropic account to keep data for 30 days. When it can't, the
  model is changed by hand to `BACKUP_MODEL` (`shared/lib/ai/model.ts`).
- Set a monthly spend limit in the Anthropic console.
- Put KOS's own best captions in the Brand voice. The default ones were written for it.
- Confirm the seasons (`REGION_SEASONS`): Miami all year, Chicago May to September,
  Connecticut and Greece May to October.
- Once a year, type in the new dates of the Miami Boat Show and the Grand Prix
  (`features/marketing/domain/key-dates.ts`). A year without them just doesn't show them.
- Say in the privacy policy that KOS uses AI tools to run the business.
- Boat owners' OK for their boats' photos in marketing, if the agreement doesn't cover it.

**Next for marketing: what our own Instagram posts did.** Reading KOS's own account (reach,
likes, saves) needs only Meta's standard access, no app review. Idea Studio could then learn
from what worked.

**Still to do.** Most need a migration, which goes live in two steps (AGENTS.md).
- **The same line in the iPhone app.** Its sign-up doesn't say that offers and news come by
  email, and a login made there is on the list like any other. Add the line
  (`OFFERS_LINES.agree`) before the app goes to anyone outside the team.
- **An index on `message.customer_id`.** The table has none, so looking for one person's
  messages (deleting a guest, joining the mailing list's record of them) reads the whole
  table. Fine while it's small. Needs a migration.
- **Failed and Cancelled statuses.** A campaign is Draft, Scheduled or Sent. A cancelled
  schedule goes back to Draft, so does one Resend took and sent to nobody (shown as "Not
  sent" until it's sent again or deleted), and a status from Resend KOS doesn't know keeps it
  Scheduled while the hourly job asks again. Their own statuses need a migration.
- **A campaign Resend stopped partway, or holds for a day.** One that failed after its first
  emails counts as sent, and only its delivered count shows it stopped early. One Resend
  keeps in its queue stays Scheduled with nobody told. Both could show on the Campaigns
  page.
- **Bounced apart from unsubscribed.** A hard bounce of a campaign email is recorded as
  an unsubscribe (source "resend:bounced"), so the Mailing list shows Unsubscribed and
  only the person can sign up again, even after a typo is fixed. A booking email's
  bounce changes nothing, and Resend's `email.suppressed` and `email.failed` are
  ignored. A Bounced state of its own needs a migration.
- **An unsubscribe doesn't stay with the old address.** It's kept on the person, so when
  their email changes it goes with them and KOS forgets the old address. A later list, Add
  person or the news page can then add that address as someone new, who gets campaigns. A
  small do-not-email list of addresses, checked by all three, would close it. Needs a
  migration.
- **A contact in several lists.** A customer belongs to the list they first came from.
  Someone who is both a guest and a waiver signer is only in the first list's segment
  (everyone is always in "Everyone").
- **Templates of the team's own.** New campaign's templates are in the code, and Duplicate
  copies a campaign; the team can't save a template.
- **The brand look** of the campaign email, to match the site.
- **A late unsubscribe after agreeing again (small, pre-existing).** Resend sends
  `contact.updated` for any change to a contact. If someone agreed again in KOS after
  unsubscribing in Resend, and the team edits that contact in Resend (a name, say)
  before the sync has subscribed it again there, the webhook records a fresh
  unsubscribe. It errs toward not emailing them; the event doesn't say when the
  unsubscribe itself happened.
- **Small things in the screens.** A draft keeps the day it's planned for but not the time,
  so the time is picked again when it's opened later (keeping it needs a migration). The
  draft retries a save only when the action answers its
  generic "Couldn't save the draft" (a unit test holds the two together); a retryable
  flag from the action would be cleaner.
- **Clean up the "[dev]" segments in Resend.** An early sync from local dev, before the
  test-only rule, put 192 dev-database users (copies of real accounts) into "[dev] KOS ·
  Everyone" and "[dev] KOS · Accounts". No email went to them. Delete both segments, and
  those contacts if production hasn't synced them by then.

## 8. Safety nets
- **The database tests on a schedule.** GitHub runs the type check, lint and the unit
  tests on every push to `dev` (done 2026-12-18, `.github/workflows/checks.yml`). The
  database tests still run only by hand: they take about 80 minutes and need a throwaway
  copy of the trial database.
- **Automated access tests:** every role against every door.
- **Error monitoring (Sentry)**, so a failed payment or checkout alerts us.
- **Startup check** that every required environment variable is set.

## 9. Cleanup
- **Palette overrides:** `gray-100`, `red-500` and `red-400` in `globals.css` replace
  Tailwind's default shades with different colours. For example, `gray-100` is really a
  slate-300 tone and `red-500` is an orange. About 70 uses across the site; move them to
  semantic colours page by page as screens are redone.
- **The wording pass for the rest of the admin, when Aidan says so.** Marketing's labels
  went to the standard professional names on 2026-12-23 (UI-GUIDE, Text); other screens
  still have chatty ones ("What are they?", "What they want", "Why it's moving", "How they
  sign in", "What can they open?") and "optional" tags.
- **The news page shows only the first featured post** (`app/(root)/(misc)/news/page.tsx`).
  Any other featured post is left out of the list, so visitors never see it.
- **Closing a stale checkout leaves no trace on the trip.** The `tick` sweep cancels the
  payment but writes no event, so the trip's history doesn't show it (PORTALS 10.2 wants
  every automatic step there). Seen in wave 0's proof on trip 1002.
- Replace `public/sitemap.xml` / `robots.txt` with Next's built-in `app/sitemap.ts` and
  `app/robots.ts`. Vercel serves the committed copies, not the ones the build writes
  (seen on the dev site, 2026-12-18), so they are only as fresh as their last commit.
  They were regenerated that day; the sitemap still lists `/icon.png`, `/apple-icon.png`
  and ten boat pages by id. The change also removes the last `npm audit` warnings, which
  come from next-sitemap.
- **The boat page's Save heart saves nothing.** It fills until a reload
  (`features/boat-page/components/BoatActions.tsx`). Build saved boats, or take the
  heart off.
- **Small duplicates in the code (found by the 2026-12-18 sweep; none is a fault).** Fold
  each in when its file is next touched. Two builders of calendar files each carry their
  own escape and fold helpers (`shared/lib/calendar/ics.ts`,
  `features/messaging/templates/ics.ts`). Resend's signature check is written twice and
  only one copy has tests (`features/inquiries/inbound-email.data.ts` has the other). The
  search-text escape helper exists four times (`likePattern` and three private
  `likeContains`). The two Promote modals differ by three strings. `firstName`,
  `messageOf` and `clock` are copied between files. `sailsAtSql`
  (`features/trips/queries/trip-sql.ts`) is used only by its own test. Three database
  scripts keep private copies of the host-guard helpers that
  `database/scripts/target.rules.ts` exports, and `clientConfig` is copied into seven
  scripts, with a read-only variant in an eighth (`rehearse-rebuild.ts`); seven of the
  eight are scripts of the switch-over night, so change them only together with a new
  rehearsal.

## 10. Later: not built in the rebuild
Left out on purpose (APP-STATE section 14).
- **The QuickBooks export:** payments, refunds, owner payouts and fees (15.5). Needs the
  accountant first.
- **Charging a saved card** on the due date, if the guest agreed at checkout (8.1).
- **Trip credits** after weather (9.4).
- **A captain view:** upcoming trips and check-in (12.4).
- **Euros for Greece** (Luke #9). Needs a currency on every money row (the unused `trip.currency` and `region.currency` were dropped in 0094).
- **Big yachts with their own crew** (Luke #10): a boat flag, so no KOS captain is needed.
- **Owner payouts, next steps:**
  - a manual hold on a payout (a damage claim), so the daily run skips it
  - 1099s: let Stripe file them (Connect → Tax forms) or do it outside; a W-9 for owners
    paid by Zelle
- **Marketplace emails, next steps.** Reading Boatsetter and GetMyBoat emails is built
  (`docs/MARKETPLACE_LEAD_INGESTION_PLAN.md`). A failed one is tried again when Resend
  delivers it again. Its "later" list is still open:
  - a script to read the stored emails again after a parser fix
  - how long to keep the raw emails (the plan said about 180 days)
  - assigning marketplace leads automatically by source (to each admin in turn, say; a
    marketplace's lead is never a broker's)
  - attachments, which are ignored today

---

### Amenities as a fixed list (parked 2026-11-12)

The search's Amenities filter finds boats by the words in their free-text features
(`features/search/lib/amenities.ts`): 14 amenities, each a short list of words. It works
on today's data, but it's a stopgap: a boat that words an amenity differently is missed.

The proper build, when it's worth it:
- a fixed list of amenities, and each boat stores the ones it has (ids, not phrases)
- the admin boat page and the owner's listing form tick from that list; free-text
  "highlights" stay beside it for anything else
- the 173 live boats are re-tagged once (by the same word match, then checked by hand)
- the search filters on the ids, and the boat page shows them from the list

It needs a schema change, so it waits for a go-ahead.

## Done by the rebuild (on `dev`, live at the cutover)
- **Brokers see no other trip's number or imported event title (2026-12-20).** In what a
  change they make tells them (errors and warnings) and on the trip's timeline (PORTALS
  5.1, `features/trips/domain/hide-trip-refs.ts`).
- **Go-live steps done and calls made (2026-12-18).** APP-STATE 16.1 has the detail.
  - **The maintenance switch** is built in both apps. Both were tried on Vercel with
    the switch on, and the old app's is on the live site, switched off (APP-STATE 16.2, "As
    built").
  - **`dev` is pushed** and builds on Vercel on every push, as dev.kosyachts.com on the
    trial database.
  - **The rehearsal on a copy of production** passed from start to end on an untouched
    copy, with Aidan's OK. It was the first time production's data was read. What is
    left of it is in section 1, "Before the cutover".
  - **Stripe's test-mode webhook** goes to the dev site, so test payments made there
    are recorded. The old test endpoint that sent to the live site is deleted.
  - **Bank debit at launch: on.** The live payment method configuration has it on;
    switching it off is one change in Stripe (APP-STATE 16.3 step 12).
  - **The repo stays public** (decided 2026-12-17).
  - **The database passwords were changed** on 2026-12-18: production's and the trial
    database's (APP-STATE 16.1).
- **The cutover's scripts and runbook (2026-12-13).** One night instead of two releases
  (APP-STATE section 16, SCHEMA section 13). `npm run db:rehearse` runs the whole chain
  to 0107 and passes on the dev copy, and takes `--parent` for a copy of production.
  `after-rebuild.ts` exits 0 at 0087 and has `--no-stripe`; its `--live` needs
  `--confirm-prod` and `main`. On prod the runner refuses to apply 0088 without
  `--include-drop`. `set-super-admin.ts` has a
  production mode. The pre-drop fix exports, then clears, what 0088, 0100 and 0102 refuse on.
  `npm run db:rehearse -- --checks <ENV_NAME>` prints, read-only, who the first
  scheduled runs would write to, what the first owner-payouts run would pull back, boats
  with expired insurance and guests who can't sign in on their own. Production's two
  newer commits are merged into `dev`.
- **Money in SQL (2026-11-18).** Each trip's figures are kept in `trip_figures`, worked
  out again after every money change, so reports, To collect, the Trips list's money and
  search by amount add trips up in the database (ARCHITECTURE section 2). The rules stay
  in `shared/money` only.
- **The card fee** is one flat 3.99% Service fee on every trip. The $0.99 and the Zelle
  waiver are gone.
- **Partial refunds and the balance.** A refund that lowers the price adds a refund
  credit line, so a goodwill refund no longer shows as owing.
- **The money model:** one payment per Stripe payment, keyed by trip, every price in
  cents, real foreign keys.
- **Owners block dates** in the portal.
- **A dispute holds the owner's waiting pay**, and so does a cancellation until owner
  pay is decided again.
- **Sign-in safety (2026-10-30).** Better Auth's admin endpoints are off for browsers; an
  email confirmed from outside the account turns its texted sign-in off; the phone
  sign-up proof is single-use and rate limited; sign-in redirects can't leave the site;
  one auth secret (`BETTER_AUTH_SECRET`, else `AUTH_SECRET`); an Owner's payout-detail
  change is logged and alerts the team; deactivations are logged; sessions that expired
  over 30 days ago are deleted daily (ARCHITECTURE section 9).
- **Confirm by code, never by a link (AUTH-2, Aidan's call 2026-10-30).** An email
  counts as confirmed only when a 6-digit code is typed in while signed in as that
  account. Before, a password sign-up was emailed a "Confirm my email" link that anyone
  could re-send without signing in; the real owner clicking it confirmed the account and
  linked their trips while whoever signed up kept the password and session. Built:
  - No link after a password sign-up. The sign-up form (the sign-up page and List your
    boat) shows the code step instead, "Confirm your email", with a quiet Later that
    goes on to where they were going. An owner invite's sign-up skips it: accepting the
    invite with that email confirms it.
  - Profile's Unverified · Verify opens the same code step under the email row; it
    sends only when the person presses "Email me a code".
  - The server refuses a confirm code, and a request for one, unless the request is
    signed in as that email: "Sign in first, then enter the code."
    (`SIGN_IN_TO_CONFIRM_EMAIL`).
  - Old "Confirm my email" links still in inboxes confirm nothing: they open the
    profile's code step in a signed-in browser (`/profile/settings?confirm=code`), else
    sign-in. The public "send the link again" (`/send-verification-email`) is off.
  - An admin changing someone's email sends nothing now; the new email shows Unverified
    until the person confirms it with a code.
  - The code email says what it's for: "Your code to confirm your email", or the
    sign-in wording.
  - The profile's email change is by code too (next item).
  - The 179 unconfirmed password accounts in the trial confirm at their next code
    sign-in, booking, payment or profile Verify.
- **The email change by code (AUTH-2's option (a), 2026-10-30).** The profile's "change
  my email" used to end with a "Confirm my new email" link to the new address that
  worked for whoever opened it, even signed out (it signed them in). Someone could sign
  up with their own address and a password, change the email to a stranger's, and the
  account took the stranger's address and trips the moment the stranger clicked, while
  they kept the password. Now every step is a code typed into the signed-in profile:
  - Pencil on the Email row, type the new address, "Email me a code".
  - A confirmed account first gets a code at its current address ("We emailed a code
    to …"), and that email names the new address. An unconfirmed account skips this:
    its address may be a typo, and nothing is linked to it yet.
  - Then a code to the new address ("Your code to change your KOS Yachts email to this
    address"). Entering it changes the email, confirmed; the row shows it as Verified,
    an account with no customer yet links the one with that address (one that has a
    customer moves its email there: next item), and the phone stays verified.
  - The new address's code works only typed into the account that asked for it: not
    signed out, not in another account, not to sign in or confirm. An address that
    already has an account gets no code, and the profile answers the same either way
    (its "No code?" line says so without saying whether one exists).
  - Cancel at every step changes nothing. Wrong, expired and too-many-tries codes say
    so; signed out meanwhile says "For your safety, sign in again to change your
    email".
  - Better Auth's link flow (`/change-email`) is off, nothing sends a confirm link any
    more, and every old link in an inbox (confirm, approve or confirm-new) changes
    nothing: it opens the profile in a signed-in browser, else sign-in.
- **Trip emails follow a new email (SCHEMA-REVIEW 4.5, 2026-10-30).** When someone
  confirms a new email (the profile's change by code, a code sign-in, a password reset),
  their guest record takes it, so trip emails, pay links, receipts and reminders go there,
  and so does their Stripe customer. An unconfirmed email (an admin's edit) is never
  copied. If another guest record already has the address, nothing is copied or merged:
  a note on their Activity says so, for staff to sort out by hand. On their person page
  the Email row is the email they sign in with, with an amber line while trip emails
  still go elsewhere.
- **Texted sign-in codes outside production** are off unless `ALLOW_REAL_SMS=1`, like
  every other text, so a test on dev or a preview never texts a real phone.
- **Signing in (2026-11-06; ARCHITECTURE section 9, Signing in).**
  - Each person lands in their own area (the admin, the broker portal, the owner
    portal, the captain dashboard, else their profile), unless they were on the way to
    a page. A signed-in person who opens the sign-in page goes to the same place.
  - New admins, brokers, captains and crew get a set-up email: sign in with a code; a
    password is optional, and choosing one signs them in. A guest with no password who
    uses Forgot password gets "Choose a password", never "created for you".
  - One message for a deactivated person, every way in.
  - Sign-up takes a one-letter name and no phone.
  - Email codes are limited per address (3 in 10 minutes), so an office isn't blocked.
    Texted codes are counted in the database too.
  - Your profile in the admin and broker menus, the captain dashboard in the menus, a
    403 page that links to your own area, " | KOS Yachts" once in each tab title, and
    "Send a new code" for text codes.
- **Turnaround per boat** in the boat form. Changing it re-pads the boat's blocks.
- **Staff see a conflict before the guest does.** Imported calendars are checked when a
  trip is quoted or changed, and a clash after each sync is flagged and alerted.
- **The schema left on purpose** after the 2026-10-16 cleanup (the old spreadsheet's
  agent, commission and paid columns, `booking_status_history`, `booking.admin_notes`)
  is carried into the new records (commissions, history events, staff notes and each
  trip's "migrated" event) and dropped with the old tables in 0088.
- **Owner pay on a cancelled trip** is the owner's share of the money KOS kept, suggested
  for staff to confirm (Luke #7). Refunds without a cancellation leave the owner's pay
  alone (9.7).
- **Owners confirm trips** by link or in the portal (PORTALS wave 4).
- **Broker commissions** are frozen at booking, locked when the trip ends, and paid by
  Zelle or payroll from Money > Commissions (PORTALS wave 5).
- **Hand refunds not sent yet** wait in Money > To pay until Mark sent, and the money
  rules leave them out of what KOS kept (PORTALS wave 5).
