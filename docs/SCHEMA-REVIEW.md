# Schema review: does it make sense?

_2026-10-30. For Aidan. Every table file was reread, and every number below comes from read-only queries on the trial database (the `dev` copy, never the live one). Each finding was then checked a second time against the code and the data. Findings that didn't survive that check were dropped or corrected. Nothing in the schema was changed._

How to read it: section 1 is the short answer. Section 2 answers your four questions. Section 3 covers the things that look fishy but are right. Section 4 covers the things that really should change. Section 7 says what order to do them in.

---

## 1. The verdict

The schema is sound. The core (trips, boats on trips, price lines, payments, payouts and the busy calendar) is well built. The database itself stops double bookings, stops money rows that don't add up, and stops a price line pointing at a boat from another trip. Your instinct that "some things are fishy" is right, but most of what's fishy is **data and missing screens**, not table design. The things that really should change:

1. **No captain can be assigned in the trial, so no trip can reach Confirmed.** 23 of 24 captains have no license expiry, the one on file has expired, and no screen can fix it (4.1). _Status 2026-11-06: Captain details sets the expiry (2026-10-30); 2 of 24 trial captains have one now._
2. **The "KOS fleet" owner doubles as "owner not set up yet" (223 of 225 boats).** So owner pay counts as $0, and margins and broker commissions come out too high (4.2, 4.3).
3. **Some live boats are sold wrong:** Chicago is priced as 1-hour trips only, and 4 Dominican Republic boats are sold as Miami trips (4.4).
4. **People data is copied and drifts,** and "is this person active?" is stored five ways. The server also doesn't check who gets put on a trip (4.5, 4.6).
5. **Deleting a login can quietly erase history about them** (4.7).
6. **About 40 columns, 2 tables and a dozen indexes that nothing uses.** One cleanup migration on the trial DB clears them (section 5).

---

## 2. Your four questions

### Q1. Should the trip number be a short code like an airline's? Is the uuid safe to show?

**Short answer: both are safe, and you can keep KOS-1042.**

- **Nothing opens a trip by its id or number alone.** The guest page `/profile/trips/<uuid>` needs you signed in as that trip's customer. Staff need a staff role. Everyone else gets a "not found" help page that never hints the trip exists. Old `/bookings/proposal/<token>` links only redirect to that same signed-in page.
- **The uuid** is 122 random bits, so it can't be guessed. It's ugly but harmless in a URL.
- **The KOS number** is only looked up in staff search and the admin assistant.
- **Why airlines use random codes:** "manage my booking" opens with the code plus a last name, and no login. KOS has no door like that, so the code would be a label either way.
- **The one real downside of counting up** is that a guest who books twice can guess roughly how many trips KOS sells. Also, the first real trips would read KOS-1006, which looks small. DATA-MODEL picked the number on purpose, because "ten forty-two" is easy to say on the phone.
- **Cheap fix if that bothers Luke:** start numbering from a non-round base such as 4117. That's a one-line change to the migration, with no code changes.
- **If he still wants airline codes:** add `trip.code`. It would be 6 characters from an alphabet with no look-alikes (no 0/O/1/I/L), unique, and generated when the trip is created. The uuid stays the real key. This touches about 40 files, all mechanical, because they go through `formatTripRef`. Rule either way: a code is a label, never something that opens a trip without sign-in.

### Q2. Why is `trip.stage` text and not an enum?

**It's deliberate, and just as strict.** The column has a CHECK (a rule the database enforces on every write) listing the 7 stages, so Postgres refuses any other value, exactly as an enum would. TypeScript also knows the 7 values. The list lives once, in `shared/domain/values.ts`.

Postgres enums were avoided because they're painful to change. A value can never be removed or renamed without rebuilding the type and every column that uses it; migration 0067 had to do exactly that just to drop `DAY_REQUEST`. A new value also can't be used in the same transaction that adds it, and the rebuild ran 0084 to 0087 as one transaction. With text + CHECK, changing the list means swapping one constraint. Which stage can follow which is checked in code (`assertMove`), and CHECKs tie each stage to its timestamps. An enum would give you neither.

**What looks inconsistent** is that 18 Postgres enums are still in the database, on older tables the rebuild didn't touch (BoatCategory, PostStatus, OwnerPayoutMethod...). Leave them, and convert one only when you next need to change its values. SCHEMA §1 already says "no new pg enums".

### Q3. Why do regions exist?

A region is the area a boat runs trips in: Miami, Chicago, Connecticut or Greece on the day of this review, and any that staff add since 0114. **Its main job is the clock.** Every time is stored in UTC, and the region's time zone turns it into "Saturday 2 PM". It also works out the local days: the balance due date, the morning-after owner payout, the day a commission becomes payable, and the reminders. Before the rebuild every boat carried its own time-zone text, and some had none.

It also does four smaller jobs:

- It keeps all the boats on one trip in one area.
- It's an on/off switch for new leads, trips and boats in an area.
- It splits the reports.
- It keeps boats outside those areas off the site (43 boats have no region, and all are hidden).

The trip keeps its own copy, so its clock doesn't change if a boat is dropped. It was 4 rows on the day of this review, so it's not over-built.

Loose ends:

- `region.currency` and `trip.currency` can only ever be "USD", and nothing reads them. Drop them (section 5).
- The names and time zones are also hard-coded in `REGION_OPTIONS`. **Done 2026-12-25 (0114).** Regions are rows a super admin adds and edits in Settings > Regions, each with a name, a time zone and the months its boats go out. `REGION_OPTIONS` and `REGION_IDS` are gone: every list, name and season is read from the rows. A region's time zone is fixed once it has a boat or a trip. The team's clock and the fallback zone are one constant each, `TEAM_TIMEZONE` and `DEFAULT_TIMEZONE` in `shared/domain/local-time.ts`.
- Greece is on with 0 boats. 0090 turned it off, and someone turned it back on in Settings on 2026-10-26 (see the questions in section 7).
- Region **data** is wrong in two places: 4 live Dominican Republic boats are filed under Miami, and 8 of the 10 "Connecticut" boats are in the Hamptons, New York (4.4). **2026-12-25 (0114):** the Hamptons, the Bahamas and the Dominican Republic are regions, added switched off. Moving the boats into them is still to do.

### Q4. Is `service_fee_bps` in cents?

**No. "bps" means basis points, which are hundredths of a percent.** 399 = 3.99%, 5000 = 50%, 10000 = 100%. Rates are stored as whole numbers so the money maths in JavaScript never touches floating-point decimals that drift. The dollars the guest pays are the SERVICE_FEE price line.

- `app_setting.service_fee_bps` is today's rate.
- Each trip copies the rate when it's priced, so changing it in Settings never re-prices a quote already sent. The trial shows this working: KOS-1001 to 1003 carry 350 (the old 3.5%), and 1004 and 1005 carry 399.
- The same unit is used by `deposit_bps`, `commission.rate_bps` and `broker.default_commission_bps`.
- The suffix always tells you the unit: `_cents` is US cents, `_bps` is 1/100 of a percent, `_percent` is a whole percent (only `boat.markup_percent`, on purpose), and `_minutes`, `_hours` and `_days` mean what they say.

Two small fixes. The comment in `appSettings.table.ts` calls it a "Card processing fee", which BUSINESS-RULES 4.2 says it must never be called. Add "(399 = 3.99%)" to each `_bps` column comment.

---

## 3. Looks odd, is right

- **Copies that freeze the past.** Each `trip_boat` keeps the owner at the time, and each `owner_payout` keeps who was actually paid, so a sold boat's old trips still pay the old owner. Each trip keeps its fee, deposit and due-day terms, plus its owner pay, so a later price change never moves a trip that's already priced.
- **`busy_time` repeats each trip boat's times.** The no-double-booking rule (an "exclusion constraint": the database refuses two overlapping rows for the same boat) can only look at one table. `busy_until` (end plus turnaround) is stored because Postgres won't allow a time-zone calculation inside that rule. Only the end is padded, so back-to-back trips don't double the cleaning gap. A foreign key with ON UPDATE CASCADE moves the row when a boat is swapped. This is the strongest part of the schema.
- **"Pointless" extra unique keys.** `trip_boat (id, trip_id)`, `trip_boat (id, boat_id)` and `boat_model (make_id, id)` look redundant, because id is already unique. They exist so other tables can point at two columns together. That's how the database proves a price line's boat is on the same trip, and that a boat's model belongs to its make.
- **The money ledger shapes.**
  - An unpaid Stripe checkout is just a PENDING payment row; there's no checkout table.
  - A refund lowers the price only if a negative "refund credit" line is added, so refunding a double charge doesn't change what the trip cost.
  - A wrong Zelle payout is undone with a new negative row, never an edit.
  - A line stores its amount next to quantity x unit, with a CHECK that they match.
- **`payment.state` instead of `status`.** "Payment status" (Unpaid, Deposit paid, Paid...) is already the name of the figure worked out for a whole trip, which is never stored. The different word avoids mixing the two up.
- **KOS's costs live in three places.** Owner pay and captain cost are on the trip boat, an add-on's cost is on its price line, and fuel, dockage and crew are `trip_cost` rows. Each has its own life, and one function (`tripEconomics`) adds them up.
- **`customer` and `user` are separate tables.** Many people KOS deals with never sign in (phone leads, marketplace guests, the mailing list). Many logins aren't customers (captains, crew, staff). Only the copying between them needs fixing (4.5).
- **Roles as a comma list ("admin,broker"), and "owner" not being a role.** The comma list is Better Auth's required format. Owner access is per owner account: one login can manage two owners' boats, and one owner can have several logins.
- **Better Auth's shapes.** `name` next to first and last name, the ban columns, `auth_verification`, and `rate_limit` storing milliseconds are all required by Better Auth. The table called `account` holds sign-in methods (password or Google), not a business account.
- **`owner_account`'s odd columns.**
  - `is_house` marks the single KOS fleet record, and a unique index allows only one.
  - `direct_deposit_since` stops a payout run paying again for charters paid before the owner switched to direct deposit.
  - The Stripe flags are a cached copy of Stripe's state, so pages don't have to call Stripe.
- **`app_setting` is a one-row table.** Every knob is a typed column with a range the database enforces, which a key/value table can't give you.
- **One `event` table with 7 optional "about what" columns.** Each link is a real foreign key, and one table feeds every timeline. Messages are a separate table because `dedupe_key UNIQUE` is what guarantees nothing is sent twice. Timelines merge the two when they read them.
- **A lead stays CONVERTED when its trip is later lost.** CONVERTED means "this lead became a trip". What happened next is the trip's own stage.
- **The id exceptions.**
  - Regions use readable ids ("miami").
  - `stripe_event` uses Stripe's own `evt_` id, which is what deduplication needs.
  - Captain and crew profiles are keyed by the user's id.
  - Migrated rows kept their old ids, so old links still resolve.
  - `"user"` is a reserved word in Postgres, so raw SQL must quote it. It's Better Auth's default and not worth renaming.
- **Imported calendar events repeat their calendar's boat.** That's safe, because every sync deletes and rewrites them using the calendar's boat.
- **`spatial_ref_sys` (8,500 rows)** belongs to PostGIS (the map extension), not to us. Leave it alone.

---

## 4. Should change (ranked)

### 4.1 No captain can be assigned, so no trip can be confirmed (high: do first)

- **What.** A captain's license is stored three ways: a USCG yes/no box, a free-text type and an expiry date. Assigning a captain looks only at the expiry, and refuses outright when it's missing or past. In the trial, 23 of 24 captains have no expiry, and the one on file ended 2026-05-29, so **0 of 24 can be assigned**. A trip needs a captain on every boat to reach Confirmed, so KOS-1005 (Reserved, no captain) is already stuck. Luke will hit this on his first confirm test.
- **Why it can't be fixed by hand today.** The only screen that writes a captain profile is "Make a captain", and it refuses captains who are already active. The two numbers the trip rules use, default trip cost and max passengers, have no input at all; default cost is empty on all 24. The expiry is also saved as midnight UTC, which is 8 PM the evening before in Miami, so a license reads as ending a day early. And `captain_profile.admin_notes` (8 rows) and `crew_profile.admin_notes` (6 rows) hold staff to-dos like "collect last name" that no screen shows.
- **A licensing point for Luke.** 3 captains hold "FL Boat License". That's most likely Florida's boater safety card, which never expires and isn't a for-hire license. Carrying paying passengers needs a USCG license (6-pack/OUPV or Master).
- **The change.**
  1. Add an "Edit captain details" row on the person page: license type, number and expiry, max passengers, default trip cost and notes. Show captain and crew notes there too.
  2. One migration: turn `license_expiry` into a `date`. Turn `license_type` into a short list (USCG_OUPV, USCG_MASTER, USCG_UNSPECIFIED, STATE_BOATER_CARD, OTHER), backfilling USCG_UNSPECIFIED from the yes/no box. Then drop `uscg_licensed`.
  3. Enter real expiry dates for the captains Luke actually uses.
  4. Optionally, add a Needs-you row: "Captains with no license expiry".
  Keep the hard rule; it's right.
- **Cost.** 1 migration, about 10 files, plus data entry. Low risk. **Can't wait:** it blocks the trial.
- **Done 2026-10-30 (step 1, no migration).** A captain's person page has Captain details: status, license type, number and the day it runs out, guests, usual trip pay and notes, each a pencil row (`CaptainDetails`, `updateCaptainDetailsAction`). Captain and crew notes now show. A picked expiry day is stored at 12:00 UTC (`licenseExpiryAt`), so it reads as that day on every boat's clock, and "Make a captain" stores it the same way. Steps 2 to 4 are still to do; step 3 (real expiry dates) is what unblocks KOS-1005.
- **Since 2026-11-06,** Make a captain asks for notes only, like Make crew. The license (type, number and the day it runs out) is set in Captain details before a trip; the hard rule is unchanged, so a captain with no expiry is still refused on a trip ("…license expiry isn't on file") and the picker says "No license expiry on file".

### 4.2 "KOS fleet" doubles as "owner not set up yet" (high)

- **What.** The house owner record should mean "KOS owns this boat, there's no owner to pay". Migration 0090 also parked every boat whose real owner isn't entered yet on that record. That's 223 of 225 boats (172 of 173 live); the other 2 belong to test owners. The real owners' names and phones are typed into `boat.owner_notes`, which the screen labels "Notes for staff" (112 boats).
- **Why it matters.**
  - The app counts owner pay on a house boat as $0, and refuses to let staff enter any. So "KOS keeps" looks like the whole charter, reports overstate margins, and a broker's commission (a % of KOS keeps) comes out too high. Trial example: KOS-1003 has $4,500 of owner pay and a $4,500 payout recorded, but KOS keeps reads $5,692.50 instead of $1,192.50. A 10% broker would be owed about $569 instead of about $119.
  - Their real owners can't be asked by link. Since 2026-11-10 (0098) nothing is recorded on its own, so each booked fleet trip waits on staff to call the owner and record their OK ("Owner not set up").
  - Only 4 of 548 rates have an owner net, so the 15% markup does nothing on almost every boat.
- **The change.**
  1. Build the "fleet share" you already decided (PORTALS open question 5, "Decided: yes"). Allow owner pay on house boats: lift the `HOUSE_OWNER_PAY` refusal in `price-boats.ts` and count it in `revenue.ts`. Statements and payouts keep skipping the house account, which `takesTransfers` already does. Fix the "house boats: always null" comment.
  2. Don't clear KOS-1001's or KOS-1003's owner pay, as BACKLOG suggests: that would erase a real $4,500 cost.
  3. When Luke's owner list arrives, use the Set owner / Move boats sheet (correction mode) to create the owners and move the boats. It will often be one owner account per charter company. Enter the nets, then clear the guest price on each rate that should follow net + markup. The first net keeps today's guest price on purpose, so prices don't jump.
  4. Optionally, rename `owner_notes` to `staff_notes`.
- **Cost.** Step 1 is about 3 files and no migration. Step 3 is data entry with Luke. Medium risk, because it decides who gets paid. **Can't wait** past the first real broker commission. Until step 1 is done, don't credit brokers on fleet-boat trips.

### 4.3 Commissions lock before the costs are in (medium: needs Luke)

- **What.** The job that marks trips Completed runs every 15 minutes. At that moment the broker's commission locks at "KOS keeps" as it stands. Staff can still add fuel, dockage and crew costs to a Completed trip, and usually do so the next day, but a locked commission no longer moves (rule 2.6).
- **Most costs are never entered anyway.** The 2 catalog add-ons have no cost. Migrated add-on lines have none, so KOS-1002's $1,000 chef and $250 jet ski count as 100% KOS keeps. Captain cost is set on 0 of 5 trip boats, and `trip_cost` has 0 rows.
- **Why it matters.** Brokers get paid on a number that's too high.
- **The change.** Luke picks when to lock: on the payable day, or when staff close the trip's books. Fill in the catalog costs. Show "cost not entered" on the money card for add-on lines with no cost. No migration, about 3 files. **Can wait** until brokers are paid real money.

### 4.4 Boat data that sells the wrong thing (medium: data, with Luke)

- **Chicago is priced as 1-hour trips.** A rate is a package: "4 HOUR, $1,200" means a 4-hour trip for $1,200. An hour rate only matches a trip of exactly that length. All 7 Chicago boats have a single "1 HOUR" rate ($275 to $1,500, described as "up to 20%"), and minimum hours of 1. So the site sells them only as 1-hour trips "from $275", and a 4-hour request gets no automatic price. It looks like an hourly price typed in as a package.
  - **Fix, in this order:** add the real packages, then raise the minimum hours, then delete the 1-hour rows. Raising the minimum first leaves nothing bookable.
  - Add a comment on `boat_rate.quantity`. Use a soft warning in the rate grid, not a CHECK: 5, 9 and 10-hour rates exist, and a real 1-hour product could too.
- **4 live boats in the Dominican Republic are sold as Miami trips.** Their labels say "Dominican Republic" or "Cap Cana Marina". 0087 chose the region from the map pin, and their pins are placeholders in Miami. They're shown, timed and priced as Miami. Hide them until Luke decides. Selling the DR would need a new region (America/Santo_Domingo). **2026-12-25 (0114):** that region is there, switched off. If Luke says yes: switch it on, then move the boats with Set region on the Boats list. A boat with an open trip whose time would change is refused by name.
- **8 of the 10 "Connecticut" boats are in the Hamptons, NY** (Sag Harbor, East Hampton, Montauk). The clock is the same, so nothing breaks today. But per-region reports, and any future state sales tax, would be wrong. Rename the region ("Hamptons & Connecticut") or split it. **2026-12-25 (0114):** split. Hamptons is a region of its own, switched off. Switch it on, then move its boats in the same way; their open trips go with them.
- **7 live yachts (112 to 222 ft) have no rates.** They have no "from" price and can't be booked online. That's probably "price on request"; check that those pages offer an inquiry rather than a dead end.
- **Typo:** "52ft Prestige (2017)" has `length_ft` = 521.
- **Capacity (a legal check, not code).** Rule 3.5 treats `capacity` as the legal passenger limit, but 188 boats sit at 10 to 18, which looks like listing copy. A crewed charter on an uninspected US boat is generally limited to 6 paying passengers. Luke should confirm the numbers. A `has_coi` flag may be worth adding.
- **Cost.** Data only, through existing admin screens. **Can't wait** for Chicago or the DR boats, because they're live.

### 4.5 A person's contact details are copied and drift (medium)

- **What.** The login, the customer and the broker each keep their own name, email and phone. They're copied once, when linked, and never again.
  - If a guest changes their login email, receipts still go to the old `customer.email`.
  - If a team broker is renamed, trips and commissions keep the old name, and the broker form refuses the edit ("change it on the login").
  - The Stripe customer's email is never updated either.
  - Trial: 109 linked customers, and 1 phone already differs.
- **The change.** The login is the source for a linked row.
  - Copy the name at once.
  - Copy an email to the customer only once it's **verified**, because admin edits reset verification. Skip the copy and log a note if another customer already has that email. Update the Stripe customer at the same time.
  - Copy a phone only once it's verified, and never an unverified one. A phone-only inquiry attaches to the customer with that phone, so copying an unverified number would let someone pull another person's bookings into their account.
  - For brokers with a login, read the name, email and phone through the login.
- **Cost.** No migration, about 6 files. Low risk. **Wait?** Do it before real guests edit their profiles.
- **Done 2026-10-30 (the email, no migration).** Trip emails, pay links, receipts and reminders now follow a guest's new address once they confirm it.
  - **When.** Every time a login's email is confirmed, and every new session: a confirm code, the profile's email change by code, a code sign-in, a password reset, a phone sign-in. (Accepting an owner invite confirms an email without linking, so that one is copied at their next sign-in.) `linkCustomerToUser` copies the login's email onto their linked customer when the two differ (compared lowercased and trimmed), under the email's contact lock, in the same transaction. A second confirmation with the same email does nothing.
  - **Never copied:** an unconfirmed email (an admin's edit stays unconfirmed until the person types a code), a marketplace relay address, and a stand-in `@kos.placeholder` address (`loginEmailToFollow` in `shared/domain/contact.ts`).
  - **On a copy:** "Email updated to match their login: old → new" on the person's Activity, and the Stripe customer's email is updated after COMMIT (`updateStripeCustomerEmailFlow`; it never throws, and a failure is logged with the ids, never the address).
  - **The clash rule.** If another customer already has the new address (unlinked, or linked to someone else), nothing is copied and nothing is merged. A `customer.email_clash` note goes on the person's Activity, once per address: "Their login email changed to x, but another guest record already uses it, so trip emails still go to old. Staff: sort it out by hand." Once staff free the address on the other record, the person's next sign-in copies it.
  - **Staff edits.** On a linked guest's person page, Details' Email row is now the login's email (its pencil changes the sign-in email, which then shows Not verified until they confirm it with a code; Login details' row just says "Same as their email"). While their trip emails go elsewhere, the row has a one-line amber note: "Trip emails go to old@… until they confirm this one" (an admin's edit), "… until they next sign in" (the copy hasn't run yet), or "…: another guest record has this one" (the clash). The server refuses to set a linked customer's own email to anything but the login's confirmed one, since the next sign-in would put it back. A login with a relay or stand-in address keeps the old behaviour: the customer's email is its own and staff edit it. Aidan confirmed "one email per guest" on 2026-10-30. Every staff change to a login's email, phone or name is logged on the person's Activity (`user.details_changed`, with who), so an email change is on record before the guest confirms it.
  - **Trial:** 108 linked customers, none with a different email today.
  - **Still to do:** the name, the verified phone, and reading a login broker's name, email and phone through the login.

### 4.6 "Is this person active?" is stored five ways, and the server doesn't check who goes on a trip (medium)

- **What.** The five are `user.status`, `user.banned`, the role list, `captain_profile.status` and `crew_profile.status`.
  - Only `banned` (what Deactivate sets) and the roles ever change. Nothing writes anything but ACTIVE to the three status columns.
  - 1 user is INACTIVE but not banned, so they can still sign in.
  - The role editor can't remove captain or crew.
  - The pickers check different combinations, and the server checks less than the pickers do. `assignCaptain` only checks the captain status, not whether the login is banned. `setCrew` accepts any user id, including a customer or a deactivated login.
- **The change.** Keep two switches: `banned` means "may sign in at all", and the role means "does this job".
  - Make `assignCaptain` and `setCrew` require the role and not banned.
  - Let the Access editor remove captain or crew, after warning about any future trips.
  - Then one migration drops `user.status`, both profile statuses, their 3 enums and their indexes.
  - Update ARCHITECTURE's hard-rule table, which still says "captain_profile.status = ACTIVE".
- **Cost.** 1 migration, about 10 files. Low to medium risk. **Can wait** a little, but the server check is cheap; do it with 4.1.
- **Done 2026-10-30 (the server check, no migration).** `assignCaptain` now refuses a login without the captain role (`NOT_A_CAPTAIN`) or a deactivated one (`CAPTAIN_DEACTIVATED`), and `setCrew` one without the crew role (`NOT_CREW`) or deactivated (`CREW_DEACTIVATED`), on top of the license rules (`features/trips/domain/crew-rules.ts`, with tests). The pickers list only logins that pass. ARCHITECTURE 5.5 is updated. Removing captain or crew in the Access editor and dropping the status columns are still to do.
- **Done 2026-11-06 (removing captain or crew, no migration).** Not in the Access editor: the person page's ⋯ has **Stop being a captain** and **Stop being crew** (admins and super admins). The dialog warns with the upcoming trips they're on; saving takes them off those trips (a captain is told, and the trip then needs one), sets their captain or crew profile INACTIVE (the first writes of anything but ACTIVE; the license and notes are kept), removes the role and logs it (`endJob`, ARCHITECTURE section 9). Make a captain and Make crew read the role and the status, so they work again after a stop. Dropping the status columns is still to do: the stop is now the one thing that sets a profile's status, so dropping them means reading the role alone.
- **Done 2026-11-10 (0102, `user.status` only).** It went with `status_idx` and the `UserStatus` enum; the three queries that also asked for ACTIVE already check `banned`. 0102 refuses to run while any login isn't ACTIVE, so prod's INACTIVE but not banned login has to be banned, or set ACTIVE, first. The two profile statuses stay: the stop sets them.

### 4.7 Deleting a login can erase history, and Better Auth's admin endpoints skip the app's rules (low to medium)

- **What.** `event.subject_user_id` is ON DELETE CASCADE: deleting the user deletes those rows. The delete guard (`hasNoRecords`) only checks events the person *did*, not events *about* them. So deleting an unused login silently removes rows like "Assigned to X" from a trip's timeline, or a broker's rate changes. `trip_boat_crew.user_id` also cascades, while the app's rule is "never delete someone with history".
- **And the back door.** Better Auth's own admin endpoints (`/admin/remove-user`, `/admin/set-role`, `/admin/update-user` and 12 more) could be called from the browser by any admin. The only guard was the two-factor step-up, and only when `REQUIRE_ADMIN_2FA=1`. These calls skipped the delete guard, the role-change log and the broker row. `update-user` writes any field onto a login, not just the email: "email verified", "phone verified", "two-factor on" and `username` too. `set-user-password` sets anyone's password, other admins included, and `impersonate-user` signs in as any guest, broker or owner member for an hour, hidden from that person's own session list.
- **The change.** Add a subject-event check to `hasNoRecords`. **Keep `event.subject_user_id` as CASCADE; don't make it SET NULL** (corrected 2026-10-30). The event table's `event_has_subject` rule says every row must be about something: at least one of trip, lead, customer, owner, boat or subject user. Some rows are about a login and nothing else (2 of the trial's 3, `settings.changed` and `broker.changed`, plus every "given the broker role" row). SET NULL would leave those rows about nothing, so Postgres would refuse the whole delete with a confusing check error, including the mistaken-login delete `hasNoRecords` allows on purpose. If you still want the database itself to refuse, use RESTRICT and have `deleteUser` remove the login's self-only rows first. Make `trip_boat_crew.user_id` RESTRICT (0 rows today, so it's safe). Refuse the `/admin/*` paths when they arrive as browser requests.
- **Cost.** About 2 files, plus one line in the cleanup migration (the RESTRICT on `trip_boat_crew.user_id`). **Can wait** (admins only), but it's cheap.
- **Done 2026-10-30 (the guard, no migration).** `hasNoRecords` now also counts events *about* the person, so a login with any history can't be deleted, only deactivated. One exception: changes to the login's own access on their own row that name nothing else ("given the broker role", deactivated, reactivated) don't count, so a login made by mistake and given a role can still be deleted.
- **Done 2026-10-30 (the back door, no migration).** All 15 admin-plugin paths are in `disabledPaths`, so the browser gets a 404. Better Auth checks that list only for HTTP requests, so the app's own server calls in `features/users` (create, set role, deactivate, reactivate, delete) keep working. `auth.test.ts` fails if a Better Auth upgrade adds an `/admin/` path that isn't listed (ARCHITECTURE section 9). Still to do: the RESTRICT on `trip_boat_crew.user_id`, in the cleanup migration.
- **Done 2026-11-06 (the guard covers guest and broker records, no migration).** The same "nothing on it" rule now guards deleting a guest record (trips or leads, hidden ones too; messages; consent, an opt-out or a Resend contact, though since 2026-12-23 a marketing yes or a Resend contact no longer counts; an owner's team) and a broker record with no login (commissions or clients), each from its own ⋯. A login's guard also counts its broker record's commissions and clients, and lets through `broker.changed` rows about its own empty record, so a broker added by mistake can go with that record (otherwise `broker.user_id` SET NULL would leave it behind with no login). Every delete leaves one `person.deleted` line on whoever did it. `trip_boat_crew.user_id` RESTRICT is still to do.

### 4.8 Boat insurance expiry is stored as a moment, three different ways (low: do before anyone enters a date)

SCHEMA §1 says calendar days are stored as `date`. `boat.insurance_expiry` breaks that rule, as does the captain license (4.1). Its three writers already disagree. The admin panel and the owner portal store the end of the day in the boat's time zone. The owner "List your boat" flow stores noon UTC, so a policy entered there expires around 8am Miami time on its last day. No boat has an expiry yet, so changing the type costs nothing in data. **Change:** make it a `date`, have all three writers store plain YYYY-MM-DD, and compare it with today in the boat's region. About 12 files. Whether to check it against the trip date instead is Luke's call. **2026-12-25 (no migration):** the three writers agree. "List your boat" stores the end of the day on the boat's clock too, and a boat that moves to another region keeps its last day. Making the column a `date` is still open. Also document a fourth pattern: staff-picked "paid on" days are saved as noon UTC in `commission.paid_at` and manual `owner_payout.paid_at`.

### 4.9 Smaller behaviour bugs the schema exposes (low)

- **`display_title` is a copy of `name`** on 219 of 225 boats (counting case-only differences), so fixing a boat's name doesn't reach guests. Clear it where it matches, ignoring case, and have the admin save store null when the headline equals the name. Don't add a CHECK, because the owner flow requires a title.
- **Blog "Scheduled" never publishes,** and a future publish date shows the post at once. Remove the Scheduled option, and add `published_at <= now()` to the public queries. Later, convert the status to text + CHECK, require `published_at` on PUBLISHED, and drop `scheduled_for`. (Separately, news posts aren't in the sitemap at all.) **2026-12-25 (no migration):** Scheduled stays and works. A scheduled post needs a publish date and goes up by itself within 15 minutes of it (the tick's `publish-news` step), and published posts are in the sitemap (`app/sitemap.ts`). A Published post given a future date still shows at once.
- **`trip.confirmed_at` stays set when a Confirmed trip drops back to Reserved.** Clear it in `moveStage`. Nothing displays it today.
- **Migrated open trips keep the old $0.99 fixed fee** in their fee line, but not in their fee rate. A reprice drops the 99 cents, and a fully paid guest then shows as "Overpaid $0.99". In the trial this is KOS-1005: its fee line is $185.33, while 3.99% of the charter is $184.34. Log these trips in 0087 (`fee_fixed_part`) so staff know. Don't add a 99-cent OTHER line: it would shift the fee by 4 cents.
- **Agreeing to the terms is never recorded.** Booking forms make the guest tick "I agree", then throw the tick away, and `user.terms_accepted_at` is never written. For a chargeback, Stripe wants proof the guest accepted the terms for *that* charge. Log an event at payment (which terms, when) and on inquiries. **The two user columns went in 0100 (2026-11-10)**, empty on the trial; recording the terms is still to build. **Done 2026-11-10 (0101).** Per trip rather than an event: `trip.terms_accepted_at`, `terms_version` (`TERMS_VERSION`, the terms page's effective date), `terms_accepted_by_user_id`, `terms_accepted_ip` and `terms_accepted_user_agent`, with CHECK `trip_terms_pair`. Written once, when the guest first commits: request to book, Instant Book, or the first payment on a trip staff made (the trip page shows the tick until then, and checkout refuses without it). The booking page had no tick at all; it has one now. The staff trip page says "Terms accepted {date}", and an open dispute's team alert carries the time, the terms and the IP. Inquiries aren't recorded: a question isn't a booking, and its form already requires the tick. Nothing is sent to Stripe as evidence (no evidence path exists; ARCHITECTURE 4.7). Tests: `features/trips/trip.validation.test.ts` and `features/payments/checkout.data.test.ts` (the doors refuse without the tick and take the IP and browser from the request), `prepare-checkout.test.ts`, `expire-and-dispute.test.ts`, and `test/db/terms-acceptance.test.ts`.
- **A scheduled marketing campaign still says SCHEDULED after it's sent;** the screen fakes "Sent". Have the hourly marketing-sync job set SENT and `sent_at`, and drop the never-used CANCELLED. **CANCELLED went in 0102 (2026-11-10).** A campaign's audience is also just `customer.source`, so a person is on one list only, and an import skips people who are already customers. The simplest fix for a business this size: send to everyone subscribed.
- **Reopening a lead sets it back to NEW but keeps `first_replied_at`.** Reopen to REPLIED when there was a reply, and add the matching CHECK.

---

## 5. Small clean-ups

_Status 2026-11-04: the drops, the duplicate and unused indexes, the stale comments and the SCHEMA.md and DATA-MODEL.md items are done (migration 0094 and the tidy-up before Batch 3). Each item says what was done, or why it wasn't._

**Drop: nothing uses them, no decision needed**
- `trip.currency` and `region.currency` with their CHECKs: always USD, never read. Real euros would need a currency on every money row anyway. **Done 2026-11-04 (0094).**
- `trip_boat.rate_id`: the CHARTER line's `rate_id` is the copy re-pricing reads. Keep that one. **Done 2026-11-04 (0094).** Pricing wrote it and the rate-delete check read it; both now use the CHARTER line only. On the trial it was set on 5 of 7 trip boats, each the same as its CHARTER line's but one on a LOST request with no lines.
- `user.email_notifications`, `user.sms_notifications` and the NotificationPreference enum: nothing writes them. Decide whether captains can opt out of trip-sheet texts through the same consent toggle guests use. **Done 2026-11-04 (0094).** The captain's texts read `sms_notifications` (NONE stopped them), but every trial row held the default, so a captain with a number is texted, as before. Whether captains can opt out is still Luke's question 12.
- `user.username`, its unique key and its duplicate index: hidden from everyone, and its random 0 to 9999 suffix can make a sign-up fail (230 of 288 have it). **It must leave the code in the same change** (see the safety rules in section 7, step 2). **Done 2026-11-04 (0094).** It left `auth.ts` (`additionalFields`, the create hook, `makeUsername`), admin search, the profile and user reads and the DB test fixtures in the same change; the profile's name falls back to the email's first part, as sign-up does. `rebuild-fixtures.sql` keeps it: it loads legacy rows at 0083, where the column is still required. The rule is in SCHEMA §6, rule 8.
- `user.address`, `postal_code`, `state` and `country`: filled on 1 to 5 of 288 logins, and nothing uses them. Keep `city` and `bio` for the profile checklist. **Done 2026-11-04 (0094).** On the trial: address 1, postal code 2, state 5, country 1 of 289. Account settings asked for them ("Used on invoices and receipts", which nothing did); it now asks for the home city under Personal information.
- `broker.payout_method` and `stripe_account_id`: never written; `is_team` decides payroll or Zelle. Keep `zelle_contact` and add it to the outside-broker form. Make "How they're paid" read `is_team` (it says "Not set up" for everyone today). **Done 2026-11-04 (0094).** 0 of 3 brokers held either. Every screen that says how a broker is paid already read `is_team` (Commissions, Broker rates, the broker's Earnings). Adding `zelle_contact` to the outside-broker form wasn't in this change. **Done 2026-11-06:** a super admin sets it on the broker's Broker panel; Mark paid and the broker's Earnings show it.
- `boat.showers`, `range`, `available_destinations`, `special_instructions`, `minimum_charter_days`, `crew_required` and `crew_included`: empty, or true on every boat (every trip is crewed). Show "Captain and crew included" as fixed text. Keep `day_charter`, which week-only boats may need. **Done 2026-11-04 (0094).** On the trial all 225 boats were empty or true (176 had an empty destinations list). The boat page's pill, the admin Listing's Includes row and the app's `included.crew` now say it always.
- `inbound_email.received_at`: always the same as `created_at`. Drop it, or fill it from the email's Date header. **Done 2026-11-04 (0094).** The trial had no inbound emails.
- The `two_factor` table, `user.two_factor_enabled` and `session.two_factor_verified_at`: two-factor sign-in was removed on 2026-11-02 (Luke: not required for anyone), and nothing reads or writes them. **They leave the Drizzle schema in the same change** (see the safety rules in section 7, step 2). **Done 2026-11-04 (0094).** The trial had 1 `two_factor` row, no user with it on and no session with a time.
- `app_setting.broker_max_discount_bps` and its CHECK `app_setting_broker_max_discount_range`: brokers may not discount at all since 2026-11-03 (a discount is the team's, `trip:discount`), so nothing reads or writes it and Business rules no longer shows it. **It leaves the Drizzle schema in the same change** (see the safety rules in section 7, step 2). **Done 2026-11-04 (0094).**
- `trip.confirmed_by_user_id`: 0 of 5 filled, never read. Optional. **Kept (2026-11-04):** confirming a trip writes it (who confirmed: staff, or none for Stripe), and the confirm tests check it. 2 of 7 trial trips have it now.

**Your call: you chose to keep these on 2026-10-06; they're still empty and unread**
_Dropped in 0100 (2026-11-10), the clean-up after the people and roles plan, on Aidan's "get rid of ... any schema" (2026-11-09). All were empty on the trial, and 0100 refuses to run where any holds data. Each can come back in one migration._
- The `review` table (0 rows, no code). The site uses Google reviews, the table needs reviewers to have a login, and its RESTRICT key would block deleting a reviewer. Plus `boat.average_rating` and `total_reviews`. Recommendation: drop them, and build a small trip-based review table if KOS ever collects its own. **Done 2026-11-10 (0100).** The delete guard and the trial clean-up script stopped checking it in the same change.
- `captain_profile` wish-list fields: city/state/zip, license image, certifications, specialties, languages, bio, preferred boat types, availability, the agreement fields, `total_trips_completed` (always 0; the dashboard counts real trips) and the location index. Recommendation: drop them. Each can come back in one migration. **Done 2026-11-10 (0100).** `bio` here was the captain's own; the login's `bio` stays.

**Add database checks: all current data passes, except where noted**
_Not in the 2026-11-04 cleanup: it dropped only. The checks go with the rest of step 2._
- `owner_account`: the payout method can never be OUTSIDE_APP, and "payouts enabled" needs a Stripe account. **0102 (2026-11-10) took OUTSIDE_APP out of the `OwnerPayoutMethod` enum,** so the first half needs no check.
- `boat`: capacity > 0, length > 0, turnaround 0 to 1440, minimum hours > 0, and `captain_arrangement` from its list. Add-on prices >= 0. Remove the dead `IS NULL OR` in `boat_markup_range`.
- `inquiry`: closed means both a reason and a time; `website_form` only on WEBSITE leads; at most one of hours or days. Clear hours where days are set first, because 0087 can write both.
- `message`: `sent_at` only when SENT, and `skipped_reason` only when SKIPPED.
- Phones in E.164 format (+1...). 1 user phone and 1 owner contact phone fail today, so fix those first, by asking (see the safety rules in section 7, step 2).
- `user.email` is lowercase: `CHECK (email = lower(btrim(email)))`, the rule `customer` already has. Better Auth always looks people up by the lowercased email, so one 'Jane@x.com' saved by a script would lock Jane out and allow a second account for 'jane@x.com'. All 288 trial emails pass; the rebuild fixture doesn't (step 2). Optionally the same on `owner_account_invite.email` and `broker.email`; their rows pass.
- Later: an open trip must have a region.

**Indexes**
- Drop the duplicates: `email_idx`, `user_search_username_idx` and `blog_post_slug_idx`. Drop the ones no search can use: `user_search_name_idx`, and blog author, featured, category and created. Drop the status indexes along with 4.6. **Done 2026-11-04 (0094).** The status indexes stay for 4.6. **2026-11-10 (0102):** `status_idx` went with `user.status`; `boat_rate_boat_idx`, `boat_add_on_boat_idx` and `boat_model_make_idx` (each a unique key's leading column) and `stripe_event_type_idx`, `inbound_email_parse_status_idx` and `captain_profile_license_expiry_idx` (nothing filters or sorts on them) went too. The commission role WORKED went in the same migration: only the broker who brought the guest earns.
- Add: `message (customer_id, created_at)` and `message (owner_account_id, created_at)` (customer and owner timelines filter on these), plus `trip_boat_crew.user_id` and `boat.region_id`. None of this matters at today's row counts. _Not in the 2026-11-04 cleanup (drops only). 0095 (2026-11-05) dropped the trip's broker column this list also named, and added `customer_broker_idx`._

**Data tidy (trial)**
_Not in the 2026-11-04 cleanup: no data was changed._
- Store empty rate labels as NULL instead of '' (544 rows). Clear the 11 old rate descriptions that mention "gratuity" or "7% tax".
- Clear `featured_order` on the 5 boats that aren't featured.
- Fix `length_ft` 521 to 52.
- Fill `app_setting.mailing_address`; campaigns can't send without it.

**Names, comments and docs**
_2026-11-04: the stale comments, SCHEMA.md §2 and §3 and DATA-MODEL.md are done. The rest (event.channel, event.broker_id, managed_by, the comment on guest_price_set_by_staff, crew position, the glossary, the naming rule, job_run retention, neon_auth) wasn't in the cleanup._
- `event.channel` holds three different things: the lead's channel, which Stripe event or job acted, and old values like "admin_portal". Stop writing the lead channel there; it's already in the event data. Document the column as "which automatic thing acted", and add `lead.*` to the EventType list.
- Add `event.broker_id`, and let `settings.*` events have no subject. Then `subject_user_id` stops sometimes meaning "the admin who did it".
- `boat.managed_by = 'OWNER'` means "listed by the owner", not "the owner runs bookings". Fix the hero text "Listing run by the owner" and add a comment. Nothing sets CHANGES_REQUESTED or `listing_review_note`; drop them when that enum next changes.
- `boat_rate.guest_price_set_by_staff`: add the comment "true = fixed price, false = follows owner net + markup".
- Add `crew_profile.position` (STEW, DECKHAND, CHEF, MATE, OTHER), backfilled from the notes that say "Default role: STEW".
- Fix stale comments:
  - turnaround (only the end is padded)
  - "Card processing fee"
  - "house boats: always null"
  - brokers "commissions are built later"
  - `update-boat-booking-settings.ts` saying blocks aren't re-padded (they are)
  - the "Renamed from..." history comments
  - **Done 2026-11-04**, comments only.
- SCHEMA.md §2 and §3 are missing the 0091 owner-answer columns, the 0093 commission-lock columns and 5 value lists. Regenerate them. Mark DATA-MODEL.md, still "DRAFT for sign-off", as superseded. **Done 2026-11-04:** §2 is `values.ts` and §3 the table files, word for word, after 0094; DATA-MODEL.md says it's superseded.
- Add a glossary to SCHEMA.md:
  - user = a login
  - account (table) = a sign-in method
  - owner_account = an owner
  - the "customer" role = no staff role
  - inquiry = "Lead" on screen
  - trip boat = "charter" to owners
  - stage / state / status
  - `_bps` / `_cents` / `_percent`
- Write the naming rule into SCHEMA §1: `is_*` for an on/off switch, `*_at` for a moment, `*_on` for a calendar day, booleans NOT NULL, and actor columns `*_by_user_id`. Apply it only when a table is touched anyway.
- Delete `job_run` rows older than 90 days in the daily job; it grows by about 146 rows a day forever.
- **`neon_auth` (corrected 2026-10-30).** The trial DB has a `neon_auth` schema with 9 tables: a second `user`, `account`, `session` and `verification`, plus `jwks`, `organization`, `member`, `invitation` and `project_config`. 8 are empty. `project_config` has 1 settings row, dated 2026-10-22 02:47 UTC (10:47 PM Eastern on Oct 21), that points at this trial branch's own address. So Neon Auth (Neon's hosted Better Auth) was switched on for the trial branch itself, not copied from production. Nothing links it to our tables in either direction (no keys, triggers, functions or views), no code uses it, and Drizzle never looks at it. It does give the branch a public sign-up address that anyone could use. Neon Auth is set per branch, so there's no single project switch. **Turn it off with Neon's own switch, deleting its data:** `neon neon-auth disable --branch dev --delete-data`. Don't `DROP SCHEMA` it by hand: that would leave Neon's service, and its `neon_auth` role, pointing at tables that are gone, and since our login is a member of that role the DROP would actually run. Production and development need their own look (BACKLOG, Waiting on Aidan).

---

## 6. Every table

| Table | What it holds | Rows | Verdict |
|---|---|---|---|
| trip | One outing for one customer: stage, channel, region, who it's assigned to, the fee/deposit/due-day terms frozen at pricing, and the guest's terms acceptance (0101, 2026-11-10) | 5 | Small fixes |
| trip_boat | One boat on a trip: times, guests, owner at the time, owner pay, captain, the owner's answer, soft removal | 5 | Small fixes (4.2; rate_id dropped in 0094) |
| trip_line | The price the guest sees, one row per line; the total is the sum | 10 | Good |
| trip_cost | KOS's other costs: fuel, dockage, crew, other | 0 | Good |
| trip_boat_crew | Crew on a boat besides the captain | 0 | Small fixes (4.6, 4.7) |
| payment | One guest payment; a PENDING Stripe row is the open checkout | 6 | Good |
| refund | Money given back, or a staff correction | 0 | Good |
| dispute | A chargeback, as Stripe reports it | 0 | Good |
| owner_payout | Every payment to an owner per trip boat; a void is a new negative row | 2 | Good |
| commission | What a broker earns on a trip: rate frozen, then locked and paid | 0 | Small fixes (4.3) |
| stripe_event | Every Stripe webhook, keyed by Stripe's id, so each is handled once | 10 | Good |
| legacy_quote_link | Old proposal links mapped to their trip | 3 | Good (temporary) |
| boat | Listing, owner, region, markup, booking rules, documents | 225 (173 live) | Small fixes (4.4, 4.9, section 5) |
| boat_rate | Package prices: owner net, guest price, pinned flag | 548 | Small fixes (Chicago, labels) |
| add_on | The fleet-wide add-on catalog | 2 | Small fixes (no costs entered) |
| boat_add_on | Which add-ons a boat offers, with overrides | 2 | Good |
| busy_time | The one calendar the database guards against overlaps | 1 | Good |
| boat_external_calendar | Owners' iCal feeds | 2 | Good |
| boat_external_calendar_event | Events imported from those feeds | 1 | Good |
| boat_make | Boat makes | 181 | Good |
| boat_model | Models under each make | 144 | Good |
| region | The areas KOS charters in: time zone, months and on/off switch | 4 | Good (currency dropped in 0094; staff add their own since 0114) |
| review | Meant for KOS's own reviews; nothing used it | 0 | Dropped in 0100 (2026-11-10) |
| user | A login: Better Auth fields plus profile, and its first sign-in (`first_signed_in_at`, 0096 on 2026-11-06; not one of Better Auth's fields) | 288 | Small fixes (4.6, section 5) |
| session | Signed-in devices | 6 | Good |
| account | Sign-in methods (password or Google) | 288 | Good |
| auth_verification | One-time email and reset tokens | 0 | Good |
| rate_limit | Sign-in attempt counters: per caller, and codes sent per email address or phone, hashed (since 2026-11-06); tries at the website's forms, texted codes, sign-ups and owner invites too (since 2026-12-25) | 2 | Good |
| two_factor | Authenticator secrets, unused since two-factor sign-in was removed (2026-11-02) | 1 | Dropped in 0094 (2026-11-04) |
| customer | Everyone KOS deals with, login or not: contact, consent, Stripe customer, and the broker whose client they are (0095) | 111 | Small fixes (4.5) |
| broker | An outside broker, who has clients and earns when their login isn't an admin's, or a team record, which never does (0095). Since 2026-11-06 no screen makes a team record or one with no login | 3 | Small fixes (4.5; the dead payout columns dropped in 0094) |
| owner_account | Who a boat belongs to and who KOS pays | 4 | Small fixes (4.2, 2 checks) |
| owner_account_member | A login's place (owner or manager) in an owner account | 2 | Good |
| owner_account_invite | An emailed invite; only the token's hash is stored | 1 | Good |
| captain_profile | Captain details for a login | 24 | Should change (4.1) |
| crew_profile | Marks a login as crew | 18 | Questionable (status unused, position in notes) |
| inquiry | A lead, before there is a trip | 2 | Small fixes (4.9, checks) |
| event | The single history table | 61 | Small fixes (4.7, channel) |
| message | Every email and text, deduplicated | 2 | Good (add 2 indexes) |
| inbound_email | Raw marketplace emails, stored before parsing | 0 | Good (received_at dropped in 0094) |
| marketing_campaign | One marketing email, sent through Resend | 1 | Small fixes (4.9) |
| blog_post | News posts | 98 | Small fixes (4.9, indexes) |
| app_setting | One row of Luke's knobs | 1 | Good (fill the mailing address) |
| job_run | One row per scheduled job run | 6 | Small fixes (retention) |
| spatial_ref_sys | PostGIS's own catalog of map coordinate systems | 8,500 | Good, not ours |

---

## 7. Order of work, and the questions only you two can answer

**Step 1: code only, no migration, no decision (unblocks the trial).**
1. The "Edit captain details" row, with notes visible (4.1).
2. The fleet share in code (4.2, step 1).
3. Server checks in `assignCaptain` and `setCrew`, the subject-event check in `hasNoRecords`, and refusing browser calls to Better Auth's `/admin/*` (4.6, 4.7). All three done 2026-10-30.
4. Clear `confirmed_at` on un-confirm. Add the blog date filter and remove Scheduled. Add the `display_title` save rule and the campaign SENT step (4.9).
5. Verified-only contact sync, and reading login brokers through the login (4.5). The email part is done (2026-10-30); the name, the phone and the brokers are still to do.
6. Comments and docs (section 5).

**Step 2: one cleanup migration on the trial DB (no decision needed).**
- **Types:** `license_expiry` and `insurance_expiry` become dates. `license_type` becomes a list, backfilled, and `uscg_licensed` is dropped.
- **Drops:** `user.status` and both profile statuses with their enums. The two currency columns, `trip_boat.rate_id`, the notification columns, `username`, the user address fields, the broker payout columns, the empty boat columns, `inbound_email.received_at`, and the two-factor table and columns (`two_factor`, `user.two_factor_enabled`, `session.two_factor_verified_at`). (0094, 2026-11-04, made every drop here but the statuses, which wait for 4.6, and also dropped `app_setting.broker_max_discount_bps`.)
- **Indexes:** the duplicate and useless ones out (0094), the five useful ones in.
- **Checks:** all the ones in section 5 (including lowercase `user.email`), and RESTRICT on `trip_boat_crew.user_id`. `event.subject_user_id` stays CASCADE (4.7).
- **Data:** `display_title` nulls, '' labels to NULL, `featured_order`, the 521 ft typo and the inquiry durations. (The "missing broker row" was dropped from this list on 2026-10-30: the one broker-role login without a broker row is the throwaway test admin made for the night's browser checks, not a real broker. It was deleted after the checks, with its session and guest record.)

**Safety rules for this migration** (from the night's auth and schema review, 2026-10-30):
- **Lowercase `user.email`.** Every trial row passes, but the rebuild rehearsal (`db:rehearse --fixtures`) doesn't: `database/scripts/rebuild-fixtures.sql` deliberately adds a 'Dup.Guest@example.com' login next to 'dup.guest@example.com'. A plain lowercase UPDATE won't help, because the pair then collides on the unique email. Change that fixture row, or give the migration a rule for case-only duplicates, in the same change.
- **The two-factor table and columns can go with no code change in `auth.ts`.** Since 2026-11-02 Better Auth doesn't know them (no `twoFactor` plugin, no session field, not in the adapter's schema map), so its schema check doesn't look for them. Take `twoFactors.table.ts`, its export and the two column definitions out of the Drizzle schema in the same change, or `schema-sync check` fails.
- **Dropping `username` must change the code in the same change.** Better Auth compares the code's table definitions with its own config before every auth call, page loads included. If the column leaves the Drizzle table while `auth.ts` still lists it, every sign-in fails; the other way round (out of `auth.ts`, still a NOT NULL column) fails too. TypeScript catches neither. In one change: take it out of `auth.ts` (`additionalFields`, the create hook, `makeUsername`), the readers (admin search, `profile.service.ts` and `profile.types.ts`, `ProfileIdentity.tsx`, which uses it as the fallback display name and needs a new one, `user.types.ts`, `user.service.ts`), the test fixtures (`test/db/setup.ts` and the other test files that insert it), but not `rebuild-fixtures.sql` (it loads legacy rows at 0083, where `username` is required; 0094 drops it later in the rehearsal). Ship the code and the migration together; safest is to drop NOT NULL first and drop the column once the code is live. Write the rule into SCHEMA.md: a Better Auth table can't gain a required column without a default.
- **The one bad user phone: fix it by asking, not by adding +1.** It's marked verified, but it's 10 digits starting with 0, so it isn't a US or Canadian number; it looks like a foreign number written the local way. Adding +1 would pass the CHECK and give a number no text can reach. Get the real number and country from the guest (or Luke), or set its `phone_verified` to false, and only then add the E.164 CHECK. Same for the 1 owner contact phone. The rebuild fixture's '305-555-0101' on a user also fails the CHECK, so change it too (or normalize phones in the migration). The cause is `formatPhoneNumberE164` turning any 10 digits into +1….

That's one migration file plus the matching code edits. You run it on the trial DB the usual way.

**Step 3: data work with Luke (no schema change).** Work through the owner list (4.2). Add the Chicago packages and hide the DR boats (4.4). Enter captain license dates (4.1), add-on costs (4.3) and the mailing address.

**Step 4: after a decision.** The `review` table and rating columns, and the captain wish-list fields (yours; dropped in 0100, 2026-11-10). The commission lock timing, Greece, the Hamptons region, the license types and the rest of the questions below (Luke's).

**About 0087.** 0087 is the migration that copies old data into the new tables, and it has already run on the trial DB. Two small edits to it only matter if it's ever run again on a fresh copy of the old data: log the `fee_fixed_part` trips, and optionally start trip numbers from a non-round base.

**Questions for Luke**
1. Who really owns each boat, and does KOS own any outright? (The owner list, 4.2.)
2. When should a broker's commission lock: when the trip completes, on the payable day, or when staff close the books? (4.3)
3. What does Chicago actually sell: 2, 3 or 4-hour packages, or truly by the hour? (4.4)
4. Does KOS sell the Dominican Republic? Should "Connecticut" become "Hamptons & Connecticut", or be split? (4.4) (Both are regions since 0114, switched off. Which to switch on is still his call.)
5. Should Greece stay switched on with no boats?
6. Do the 3 captains with a Florida boater card captain paid trips? Which license types count for charters? (4.1)
7. Are boat capacities the legal passenger limits? Which boats are inspected (COI)? (4.4)
8. Are the 7 big yachts with no rates meant to be "price on request"?
9. Should insurance be checked against today, or against the trip date?
10. Keep or drop the old $0.99 fixed fee on migrated open trips?
11. Marketing: one list for everyone subscribed, or real separate lists?
12. Should captains be able to opt out of trip-sheet texts?
13. Does he mind trip numbers showing roughly how many trips KOS sells (Q1)?
14. Are there week-only boats (keep `day_charter`)?

**Questions for Aidan**
1. Drop the `review` table and the boat rating columns now, reversing your 2026-10-06 choice? (Dropped in 0100, 2026-11-10.)
2. Drop the captain wish-list fields, same question? (Dropped in 0100.)
3. Record terms acceptance at payment, and drop the two user columns? (The columns went in 0100; recording the terms is still open.)
4. Turn off Neon Auth? It's set per branch: on for the trial branch since Oct 21 (1 settings row, 0 users, linked to nothing), and production and development need a look (section 5, and BACKLOG's Waiting on Aidan).
