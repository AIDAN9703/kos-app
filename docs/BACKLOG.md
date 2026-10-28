# KOS — what's left to do

The parked list, in rough priority order. `docs/APP-STATE.md` describes how things
work; this file is what we've decided to do later. Last updated 2026-10-27, after waves 0
to 3 of the portal redesign (`docs/PORTALS.md` 13.1, 13.3, 13.4 and 13.5) on branch
`redesign`. The
redesign's own later waves are planned in PORTALS section 13, not here. Items the rebuild
finished are listed at the end.

---

## 1. Next: try the rebuild, then move prod over

The rebuild is complete on `redesign`, but nobody has clicked through it, and prod still
runs the old app. The full cutover steps are in APP-STATE section 16 and SCHEMA
section 13.

### Try the new screens
- **Repoint Stripe's test-mode webhook first** (section 2). Today it sends to the live
  site, so test payments on `redesign` would never reach it.
- **The smoke pass**, in Stripe test mode on `redesign`:
  1. a quote from creation to paid and confirmed
  2. one Instant Book
  3. one Zelle payment
- Then try the rest: Today and the bell, search, People and the owner face, Money,
  Settings, Trips and the lead face, Reply, the trip page and its money card, Cancel and
  refund, Calendar and Find a free boat, the captain picker, the Boats list and the boat
  page, New boat and Set owner, the guest's trips, owner confirmation (ask an owner on a
  test account, answer by the link and in the portal), the owner portal. Waves 1 to 4's
  lists of what to look at closely are below.

### Before the cutover
- **Build the maintenance switch.** A small commit on `clean-branch`: `MAINTENANCE=1`
  shows a "back shortly" page and refuses server actions and checkout starts.
  `MAINTENANCE_WEBHOOKS=1` makes the Stripe webhook answer 503, so Stripe queues events.
- **The prod check.** The read-only queries in GAP-ANALYSIS section 9.
- **Rehearse on a copy of prod.** Through 0087, then the report, then 0088 to 0090 on
  the same copy (SCHEMA section 13). Luke and Aidan read the report: regions, owners,
  overlaps, the paid history. Fix and rehearse again until it's clean.
- **At the cutover, migrate with `--through 0087_rebuild-data`.** 0088, 0089 and 0090
  are already in the migration list, so a plain run would apply them too, and 0088 would
  drop the log and the old tables that the report and `after-rebuild.ts` read.
- **The live Stripe webhook's events.** Stripe only sends the events a webhook is
  subscribed to. Stripe Dashboard (live mode) → Developers → Webhooks → the endpoint
  `https://www.kosyachts.com/api/webhook/stripe` (exact URL: the apex domain redirects,
  and Stripe counts a redirect as a failed delivery) → **Edit destination** → events:
  - `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
    `checkout.session.async_payment_failed`, `checkout.session.expired`
  - `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed`
  - `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`
  - Remove the six `payment_intent.*` events; the app doesn't use them.

  The Connect endpoint (connected accounts) needs `account.updated`,
  `account.application.deauthorized` and `payout.failed`.
- **The payment method configuration.** In Stripe, create one with card, Apple Pay,
  Google Pay and US bank debit, and Affirm and Klarna off (Luke #13). Put its id in
  `STRIPE_PAYMENT_METHOD_CONFIGURATION` in Vercel.
- **Twilio.** Point the messaging webhook at `/api/webhook/twilio`, so STOP and START
  reach the app.
- **Vercel production settings.** `REQUIRE_ADMIN_2FA=1` and `ADMIN_ALERT_EMAIL`. Turn
  off auto-assigning production domains, so the merged build waits to be promoted.

### After the cutover
- **Boats to their real owners.** 223 of 224 dev boats sit under KOS's own record. With
  Luke's list, staff move each one on the owner's face (`/admin/people/owners/[id]`):
  "Move boats here", then "It was filed under the wrong owner". PORTALS wave 3's Set owner
  sheet does it with the nets in one save.
- **Regions.** Boats with no region are off the site (43 on dev). Staff set each one in
  the boat form.
- **Owner nets.** Only 4 of 548 dev rates have one. Without a net, a boat KOS manages for
  another owner can't be quoted or Instant Booked until staff set its owner pay by hand.
- **Release B: migrations 0088, 0089 and 0090**, about a week later, once the team
  trusts the new app. 0088 drops the old tables, which until then are there to compare
  against.
  1. First make a Neon branch from `production` named `pre-drop-<date>`, and keep it. It
     keeps the rebuild's log, the old tables, `boat.deposit_amount` and the other dropped
     columns.
  2. Then, at a quiet hour, a plain `npm run db:migrate:prod -- --confirm-prod=<prod host>`
     (no `--through`) applies 0088, then 0089 (`boat.location`'s SRID), then 0090 (the
     KOS fleet rename and Greece).

  Until release B, no other migration can go to prod: a new file comes after 0090, so
  `--through <its tag>` would apply 0088 to 0090 first (the runner refuses that unless
  `--include-drop`). If a schema fix is needed that week, do release B first, then ship
  the fix.
- **Before wave 3: decide how its migration (0091) reaches prod.** Finish release B
  before wave 3's code ships, or change the runner so release A can hold 0088 back on
  its own (`--hold-drop`). PORTALS 13.2 has both.

### Left open by wave 0 (2026-10-26)
- **Trip 1003's $4,500 payout.** KOS-1003 (Completed, Aug 24, on the 92ft Leopard w/
  Jacuzzi & Club) carries $4,500 of owner pay, and a $4,500 "paid outside the app"
  payout is recorded against KOS fleet. KOS's own boats have no owner pay, so the boat
  really belongs to an owner who isn't set up. No record names them. The boat's owner
  notes hold a contact from the old spreadsheet, the same one as on the 70ft Viking
  Princess, who matches no owner record.
  - **Luke:** whose boat is it?
  - **Then:** "correct owner" moves the trip to them, but the payout row stays on KOS
    fleet and would read "paid to the previous owner". So void it and record it again to
    the real owner, or just void it. That's a business call (PORTALS 12.5).
- **The 7 live boats with no rate.** All in Miami, on KOS fleet, off Instant Book, and
  none has ever had a rate, so none can be quoted from rates:
  - 112ft San Lorenzo (trip 1001, Lost, and one inquiry)
  - 120ft COI Event Yacht
  - 125’ COI Event Yacht
  - 130 Foot Luxury Charter Yacht
  - 130ft COI Event Megayacht
  - 137ft Custom Luxury Charter Yacht
  - 222ft Luxury Mega Yacht

  **Luke:** rate them or hide them.
- **Trip 1005's live test on `redesign`.** Nothing calls the crons locally, so:
  - Call `/api/cron/tick` twice between 9 AM Mon Oct 26 and 9 AM Wed Oct 28 (Eastern).
    The not-confirmed alert should show `redirected`, then `duplicate`.
  - Call `/api/cron/owner-payouts` on Thu Oct 29, 11 AM Eastern or later. It should
    release the $3,913 in Stripe test mode and email `owner.paid` to the test inbox.
- **Trips stuck at Reserved, at the cutover.** Since wave 0 a payment confirms a trip
  whose boats all have the owner's OK and a captain. A trip that was already Reserved
  that way stays stuck until staff touch an OK or a captain. `redesign` has none. On
  prod, after release A, run this read-only, then re-save one owner OK on each trip it
  returns:

  ```sql
  SELECT t.number FROM trip t
  JOIN trip_boat tb ON tb.trip_id = t.id AND tb.removed_at IS NULL
  WHERE t.stage = 'RESERVED'
  GROUP BY t.id, t.number
  HAVING bool_and(tb.owner_confirmed_at IS NOT NULL AND tb.captain_user_id IS NOT NULL);
  ```

### Left open by wave 1 (2026-10-26)
- **Look at the new screens in a browser** at 1280px, `md` and phone width. Nobody has
  yet: there was no admin session. Look closely at:
  - the top bar: one row at `lg`, two rows from `md` to `lg`, and the menu sheet on a
    phone; the broker's bar on a phone
  - Today's Next 7 days rows at 1280, whose chips may wrap
  - People's filter pills
  - the search bar's Searching row
  - the admin error page
  - Money's rows on a phone
  - the Settings tabs, which scroll sideways on a phone
  - turning a region off and on: the pickers should change at once
- **Turning a region off doesn't refuse new records there.** The pickers offer only
  active regions. But the server still accepts any of the four for a boat's booking
  settings, a listing, a lead, trips and the assistant's tools. Decide whether off
  should also refuse.
- **Two Zelle dialogs.** Mark sent (Money and Today) and the owner face's Record a payout
  do the same job. Make the face use Mark sent, or move both into owner payouts. PORTALS
  wave 5 moves the face's due list to Money anyway.
- **Broker edits aren't in the history.** Changes to a broker's rate, team or contact
  aren't logged. Events have no broker subject, and there's no event type for it
  (`shared/domain/event-types.ts`).
- **Search by amount misses older trips.** It reads the 400 most recently changed trips
  from the last 365 days, then payments of exactly that amount. Lifting the limit needs
  money in SQL (section 10).
- **No Undo** after a Needs you action. No undo action exists.
- **Open as owner,** on the owner face (PORTALS 9.7): the owner's portal, read-only, as
  they see it. No wave builds it yet.
- **ARCHITECTURE isn't updated for wave 1:**
  - the new folders `features/people`, `features/money` and `features/settings`
  - the `region` table's writes, now in `features/settings/queries/regions.writes.ts`
  - `getRegionChoices` and its cache tag, `pickableRegions` and `LISTING_REGION_WORDS`
- **Unused, from before wave 1:** `shared/components/ui/{alert,separator,skeleton}.tsx`
  and `userService.isAssignableStaff`.

### Left open by wave 2 (2026-10-26)
- **Look at the new screens in a browser** at 1280px, `md` and phone width. Nobody has
  yet: there was no admin session. Look closely at:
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
- **Hand refunds not sent yet.** On a cancel, a Zelle, cash or check part staff haven't
  ticked as sent is only a note. There's no pending state for a hand refund, so the money
  card's Kept, and a later owner-pay suggestion (a broker's cancel, or an old row), still
  count it as kept. Add a pending refund that "Mark sent" settles. Wave 5's To pay list
  for guests' Zelle refunds would use it.
- **Commission is an estimate.** The money card works it out at the broker's own rate,
  and it's stored nowhere. A trip can't hold a rate of its own.
  - Wave 5: freeze the rate on the trip when it's booked, store and lock the commission,
    and pay it.
  - **Luke:** does a cancelled trip pay commission? The card shows an estimate on what
    KOS kept.
- **The lead face shows the budget twice:** in the header, where a trip's total goes, and
  in the money card. Drop one if that counts as duplication.
- **Money > To collect** still has only Copy pay link. Send the balance link is on the
  trip page, Trips and Needs you.
- **KOS fleet's owner face** doesn't read "Kept by KOS" in Money yet (PORTALS 13.3 moved
  it to wave 2; it wasn't done).
- **No notice to a captain replaced in the picker.** Since wave 4, a captain is told when
  the trip is cancelled or their boat is dropped.
- **The assistant reads the old board.** Its tools use `getTripsBoard` (stages, not
  lanes). That door is kept only for them.
- **Two KOS fleet trip boats on `redesign` carry owner pay.** The money rules now ignore
  it for the fleet. Clear it in a data fix.
- **PORTALS 10.1 rows 2 and 5** aren't built, and no wave names them: a marketplace lead
  assigned to whoever last worked that guest, and a lead closed after 21 days with no
  activity.
- **Docs still to update:**
  - BUSINESS-RULES 2.6 and 15.2, and DATA-MODEL (the money diagram and its table), still
    say "KOS revenue" and "What KOS keeps" (PORTALS 12.6).
  - ARCHITECTURE has no `features/pipeline` or `features/crew`. Its W3-1 row still names
    `board.actions.ts`, which wave 2 deleted.
- **Check the extra code renames** are wanted: `monthly_summary`, `getMonthlyTrend`,
  `monthlyFigures`, `kosKeepsByBoat`.
- **Small leftovers:**
  - `attentionFlagsFor` lives in `features/trips/board.searchParams.ts`, which no longer
    holds any URL state.
  - `shared/admin/components/command-bar/commands.test.ts` still uses "Log a lead" as
    made-up test data. It's harmless.
  - Two vitest runs in the same tree at once can fail with ENOENT, since each removes
    `coverage/.tmp`. Run `npm test` on its own.

### Left open by wave 3 (2026-10-27)
- **Owner contact: should it follow the main owner once they sign in? Waiting on
  Aidan.** `owner_account.contact_email` and `contact_phone` are unchanged until then.
- **Luke's list: apply it with the Set owner sheet.** No boat has moved and no invite
  has gone out. KOS fleet still holds 223 of 224 boats.
  - Staff do it from each boat page's Change: the owner, why it moves, Ask or
    Pre-approved, the nets, and the invite for a new owner.
  - Trip 1003's "paid outside the app" payout waits on the same list (PORTALS 12.5).
- **Look at the new screens in a browser** at 1280px, `md` and phone width. Nobody has
  yet: there was no admin session. Look closely at:
  - the boat page's columns at 1280, and one column below
  - drag-to-block on the calendar, and the phone's compact month grid
  - the photos dialog with drag to reorder
  - Fill nets
  - the New boat sheet, and the Set owner sheet opened from Change
  - the Boats list's filters
- **+ → New owner** still opens the old New owner sheet, with no boat and no Ask or
  Pre-approved choice. PORTALS 9.8 says it should be the Set owner sheet, but the choice
  is per boat. It needs a decision.
- **Fill nets marks every rate it fills "Set by hand",** since it keeps today's guest
  price. Later margin changes won't move those prices. Is that what you want?
- **Small leftovers:**
  - The To go live checklist marks done items with a small green tinted circle holding
    a check. That's borderline against the "no tinted icon circles" rule.
  - The connected calendars' "synced 8 min ago" is relative to the clock, so it can
    cause a hydration warning near a minute boundary, as the old component's could.
  - The boat page's two reads (`listBoatTripBoatsIn`, `getBoatPageExtras`) have no
    database test.
- **Docs still to update:** BUSINESS-RULES now has Ask or Pre-approved and how an owner
  answers (6.3, 11.4, 11.5, since wave 4). The rest of PORTALS 12.6 isn't in yet: the
  Request to book row in §5, the Requested row in §6, 6.7, 10.1, 11.2, §14's owner and
  captain messages, and §16 (the answer window, the fleet share, the cleaning fee).
- **How 0091 would reach prod** (PORTALS 13.2) wasn't worked out: the redesign is a
  trial. It matters only if a cutover is planned.

### Left open by wave 4 (2026-10-27)
- **Try an ask end to end.** Nobody has outside the database tests. Off production the
  owner's email lands in Resend's test inbox, so the link can be opened from there: the
  ask, a yes by link, a no with Block these dates, and no answer (which needs the tick to
  run). A real text needs `ALLOW_REAL_SMS=1`, which lets texts reach real guests too, so
  try that only on a throwaway copy where every phone is yours.
- **Look at the new screens in a browser** at 1280px, `md` and phone width. Nobody has
  yet: there was no admin or owner session. Look closely at:
  - the owner line's wrapping, and the Offer another boat dialog
  - the composer's "I already have the owner's OK" tick on the phone's bottom bar
  - Overview's request cards on a phone, and the outlook's sideways scroll
  - the charter page, including Can't do it alone on a booked Pre-approved charter
  - `/o/[token]` on a phone, and the glass invite page with the sign-in form inside it
  - the owner boat page's calendar, and its Listing tab
- **Owner contact: waits on Aidan** (as in wave 3). Every email recipient, Managers
  too, gets the same link. Whoever ticks "Text me future requests" turns texts on for the
  account's contact phone, which may not be theirs.
- **A no isn't escalated** to all admins after 4 working hours (PORTALS 7.7.6).
- **The timeline's Auto and Owner chips** (PORTALS 9.3) aren't built.
- **The owner's Notifications setting** (text consent) and **Contact details** in the
  account menu aren't built. Contact waits on the decision above.
- **Earnings' "Download a monthly statement"** isn't built. It should reuse
  `features/jobs/jobs/statement.ts` through an owner door.
- **"Problem with this charter? Tell KOS"** is only a call link. Nothing is logged and
  nobody is alerted. The charter page's "Time changed" and booked-date lines aren't
  shown either.
- **Holds still read "Quote sent"** on the calendars, not "Owner asked".
- **Needs attention** doesn't flag a rate with no net, or a calendar that stopped
  syncing.
- **Admin's side of the payout words** (PORTALS 8.7): `OwnerPayoutsPanel` and the money
  card still use their own words.
- **The insurance document is public:** it's an ImageKit URL like the photos, not a
  private or signed file.
- **Edge cases, low priority:**
  - An owner who said no with Block these dates and then says yes gets "That date was
    taken in the meantime", because their own block refuses the hold. Staff are alerted
    and can answer for them.
  - On a Requested trip with several Ask boats, one owner's yes holds the whole trip
    again. A slot that lapsed on another boat can turn that yes into "date taken".
  - An owner who knows a never-asked trip boat's id can open its charter page.
- **Database tests still missing:** the owner portal's doors (`blockMyDates`,
  `updateMyBoatListing`) and wave 3's two boat-page reads.

### Check on prod after the cutover
Wave 0's proof ran every job and the webhook on `redesign`, in Stripe test mode, by hand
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

### The test-mode webhook that points at the live site
Stripe has two separate worlds: **test mode** (fake cards, fake money, for trying things)
and **live mode** (real customers). Each has its own webhooks. Today both the live
webhook and a test-mode webhook send to the same address, `www.kosyachts.com`. So
whenever anyone makes a test payment, Stripe also tells the live site about it.

- The live site recognises them as test messages, logs them and ignores them, so this
  isn't dangerous. But test payments on `redesign` never reach the rebuild.

**What to do:** in the Stripe Dashboard, switch to **test mode** → Developers →
Webhooks, and point the endpoint at the `redesign` deployment (or delete it).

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
- **Rate limits that hold across servers.** The public inquiry forms and texted sign-in
  codes are limited in each server's memory, so the limit doesn't survive across
  Vercel's servers. (Emailed codes and passwords are limited in the database.)
- **SMS countries:** restrict texted codes to the countries we serve. That stops SMS
  fraud running up the Twilio bill.
- **A real captcha** (Cloudflare Turnstile) on sign-up and the inquiry forms. (The
  sign-in page's untrue "protected by reCAPTCHA" line is gone.)
- **Content Security Policy** header.

## 5. Accounts and staff (Better Auth)
- **Two-factor for brokers.** Admins have it (on with `REQUIRE_ADMIN_2FA=1`). Brokers
  don't.
- **Retire the old "status" field.** Deactivating (a Better Auth ban) is live on the
  person's page. The staff pickers still also check the old `user.status`, which nothing
  can change any more. Turn any non-ACTIVE statuses into bans with a migration, then
  drop the checks.
- **"Log in as this customer"** for support, with a log of every use.
- **Audit log:** sign-ins, bans and impersonations. (Role changes and every money action
  are already logged.)
- **Customers can delete their own account** (privacy laws expect it).
- **Email verification for password sign-ups.** Booking or paying now needs a verified
  email, checked by an emailed code at that step. A password sign-up is still logged in
  at once with a confirm link. The stricter option is Better Auth's
  `requireEmailVerification`:
  - **New sign-ups:** a "check your email" screen instead of a login; the link confirms
    the email and signs them in, back where they were.
  - **Duplicate emails:** the "email already exists" message becomes the same generic
    "check your email" (by design, so nobody can probe who has an account).
  - **Existing unconfirmed password users:** they must click a fresh link at their next
    sign-in. Google, code and admin-invited accounts aren't affected.
  - **Clean-up:** remove never-confirmed accounts after about 7 days.

  Count affected users on production first:
  `SELECT count(*) FROM "user" u JOIN account a ON a.user_id = u.id AND a.provider_id = 'credential' WHERE NOT u.email_verified;`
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
- **Ask at sign-up.** Nobody is added to the list automatically any more, so a new
  account joins only if it's asked. A "Send me offers and news" checkbox at sign-up is
  the way.
- **Results in admin.** Opens and clicks live in Resend today ("Results in Resend" on a
  sent campaign). Resend's API can list a broadcast's recipients and clicked links if we
  want them on the campaign page.
- **A contact in several lists.** A customer belongs to the list they first came from.
  Someone who is both a guest and a waiver signer is only in the first list's segment
  (everyone is always in "Everyone").
- **Clean up the "[dev]" segments in Resend.** An early sync from local dev, before the
  test-only rule, put 192 dev-database users (copies of real accounts) into "[dev] KOS ·
  Everyone" and "[dev] KOS · Accounts". No email went to them. Delete both segments, and
  those contacts if production hasn't synced them by then.

## 8. Safety nets
- **CI:** typecheck, lint and the unit tests on every push, as a GitHub Action. The tests
  exist now (1,401 unit tests in 101 files, and 16 database tests); nothing runs them on
  push.
- **Automated access tests:** every role against every door.
- **Error monitoring (Sentry)**, so a failed payment or checkout alerts us.
- **Startup check** that every required environment variable is set.

## 9. Cleanup
- **Palette overrides:** `gray-100`, `red-500`, `red-400`, `blue-100` and `light-200`
  in `globals.css` replace Tailwind's default shades with different colours. For example,
  `gray-100` is really a slate-300 tone and `red-500` is an orange. About 70 uses across
  the site; move them to semantic colours page by page as screens are redone.
- **Closing a stale checkout leaves no trace on the trip.** The `tick` sweep cancels the
  payment but writes no event, so the trip's history doesn't show it (PORTALS 10.2 wants
  every automatic step there). Seen in wave 0's proof on trip 1002.
- Replace the stale `public/sitemap.xml` / `robots.txt` with Next's built-in
  `app/sitemap.ts` and `app/robots.ts`. That also removes the last `npm audit` warnings,
  which come from next-sitemap.

## 10. Later: not built in the rebuild
Left out on purpose (APP-STATE section 14).
- **Broker commissions:** working them out (a % of KOS's revenue, per broker; Luke #16,
  #17) and paying them. When built, broker payments join the payout ledger.
- **The QuickBooks export:** payments, refunds, owner payouts and fees (15.5). Needs the
  accountant first.
- **Charging a saved card** on the due date, if the guest agreed at checkout (8.1).
- **Trip credits** after weather (9.4).
- **A captain view:** upcoming trips and check-in (12.4).
- **Owners confirming trips in the portal** (11.4).
- **Euros for Greece** (Luke #9). The data is ready (`region.currency`).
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
  - assigning marketplace leads automatically by source (to each broker in turn, say)
  - attachments, which are ignored today
- **Promo codes.**
- **Money in SQL.** Money is worked out in code, so filtering the board by payment
  status loads every candidate. A SQL view can come later, tested against the same
  rules.

---

## Done by the rebuild (on `redesign`, live at the cutover)
- **The card fee** is one flat 3.99% Service fee on every trip. The $0.99 and the Zelle
  waiver are gone.
- **Partial refunds and the balance.** A refund that lowers the price adds a refund
  credit line, so a goodwill refund no longer shows as owing.
- **The money model:** one payment per Stripe payment, keyed by trip, every price in
  cents, real foreign keys.
- **Owners block dates** in the portal.
- **A dispute holds the owner's waiting pay**, and so does a cancellation until owner
  pay is decided again.
- **Two-step login for admins.**
- **Texted sign-in codes outside production** are off unless `ALLOW_REAL_SMS=1`, like
  every other text, so a test on dev or a preview never texts a real phone.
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
