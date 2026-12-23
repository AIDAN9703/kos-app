# The KOS Yacht Club

_Status: **plan (2026-10-31), not built.** It follows Aidan's direction of 2026-10-31: the
app is the KOS Yacht Club. Updated the same day with Aidan's answers: membership and points
belong to the login, they count from launch only (old trips don't matter), and the member
number goes in the schema (section 6.1). Every program number (points, credit, bonuses,
levels) is a placeholder until Aidan and Luke sign off (section 8). The app itself is
`docs/MOBILE.md`._

---

## 1. What it is

- **The app is a members' club, with booking built in.** You join in seconds, earn points on
  charters and on friends you bring, turn points into charter credit, show your status and
  book.
- **Free for now.** It's mostly a loyalty program. A paid membership for clients who want
  more may come later (section 9), and phase 1 is built so it can be added without a rebuild.
- **Built to spread in Miami.** A charter carries up to 10–13 people, and today only the
  person who books ever hears from KOS. The Club turns guests into members and members
  into bookers: invites in phase 1, guest invites to a trip in phase 3 (section 10).

## 2. What's there today

- **One login for the site and the app** (Better Auth): an email code, Google, a password,
  or a texted code while booking. Everyone KOS deals with is a `customer`. Signing up links
  that record to the login (`customer.user_id`), so someone who booked before joining keeps
  their trips.
- **KOS Points on the KOS Club page, `/profile/club`** (since 2026-11-12; it took the
  place of the profile's overview). `features/profile/loyalty.ts` works them out from
  trips, never stored: 1 point per dollar paid on completed charters, and 1,000 points =
  $50 credit, redeemed by asking the team. Placeholder terms. Since go-live (2026-12-22)
  the page names no dollars: `SHOW_CREDIT` in `loyalty.ts` is off until the terms are
  agreed, so it shows points and "points to your next 1,000", and the Redeem step says
  rewards are on the way. The phone app's `/api/v1/me` still sends the credit figures.
- **The app** browses boats only (`docs/MOBILE.md`).
- **The site's Yacht Club page** (`/kos-yacht-club`) is a cover page with a contact link.

---

## 3. Phase 1: Join the Club

What a member can do when phase 1 is done, in the app and on the website alike:

| Screen | What it does |
|---|---|
| **Join** | Email, then a 6-digit code: works now. Sign in with Apple once the Apple Developer account exists (it needs one). An invite code is optional. |
| **Member card** | Name, member number ("No. 0042"), member since, Founding member mark, points, credit available, and progress to the next $50. |
| **Points** | Every line in and out: the charter, invite or adjustment it came from, and points pending on booked trips. |
| **Invite friends** | Your code and link, the share sheet, and who joined, who's pending and what you earned. |
| **Profile** | Name, phone, photo; trips, hours on the water and boats sailed. |
| **Settings** | Sign out, and delete account (Apple requires it, section 6.6). |

- **The app gets tabs:** Boats and Club, then Trips later.
- **Staff,** on a person's page in admin: their points and history, and **Adjust points**
  (add or take away, with a required reason). Admins only, through a new `club: ["adjust"]`
  permission. Brokers can edit customers but not points. There's no review queue: an
  adjustment applies at once and is logged.
- **The website's `/profile`** reads the same balance, so the two never disagree.

**Not in phase 1:** spending credit at checkout (it comes with in-app booking; until then
the concierge applies it), guest invites to a trip, push notifications, perks for levels,
and the paid membership.

---

## 4. How points work

All numbers are placeholders (section 8).

- **Charters:** 1 point per dollar paid, added when the trip is completed (the nightly
  `complete-trips` job, or staff). A booked trip shows its points as pending.
- **Points follow the money that stayed.** A refund or a lost dispute after completion
  takes points back. A balance paid after completion adds them. Gratuity paid outside KOS
  earns nothing.
- **Invites:** when a friend you invited completes their first paid charter, you each get
  1,000 points ($50 of credit). Section 7 says who counts.
- **Credit:** every 1,000 points is $50 off a future charter. Until the app takes
  payments, the member asks the concierge, staff record the redemption, and the trip gets
  a discount line (`DISCOUNT`, a kind trips already have).
- **No cash value.** Points can't be transferred or cashed out, and the terms page says so.
- **From launch only.** Points start when the Club launches. Trips before it don't count
  (Aidan, 2026-10-31: the platform isn't in full use yet, so there's no history worth
  carrying over).
- **Members earn, others don't.** A charter earns points only if the person who booked it
  is a member when it's completed. Join before the trip, and it counts.

---

## 5. Status

- **Levels:** status grows with lifetime points (points earned, not what's left after
  spending). The levels have no names until Aidan and Luke pick them: they were taken out
  of `/profile` in September ("not naming it that for now"). Meanwhile the card shows
  lifetime points and the member number.
- **Founding members:** the first 500 people to join keep a "Founding member" mark for
  good. It costs nothing, and it gives the launch a reason to join now.
- **Perks** for levels come later (section 9). They'll be settings, so changing a perk is
  never a rebuild.

---

## 6. How it's built

### 6.1 Data (a new feature, `features/club`, which owns these tables)

| Table | What it holds |
|---|---|
| `club_member` | One row per login that joined: `user_id` (unique), `member_number` (unique, in join order from 1: "No. 0042"), `joined_at`, `referral_code` (unique, short, no look-alike characters), `referred_by_member_id`, `plan` (`FREE` now; section 9), `founding`. |
| `points_entry` | The ledger: `member_id`, `kind` (`CHARTER`, `INVITE_BONUS`, `REDEEMED`, `STAFF_ADJUSTMENT`, `EXPIRED`), `points` (signed, never 0), `trip_id`, `referral_id`, `note`, `created_by_user_id`, `created_at`. The balance is the sum. |
| `referral` | `referrer_member_id`, `referred_member_id` (unique: one referrer per person), `status` (`JOINED`, `QUALIFIED`, `VOID`), `qualifying_trip_id`, `qualified_at`. |

- **Membership and points belong to the login** (Aidan, 2026-10-31), not the customer
  record. You need an account to be in the Club, and nothing before launch carries over.
  A trip reaches its member through its customer, whose login is `customer.user_id`.
- **The member number is its own column** in `club_member`, not on `user`. Staff, owners
  and brokers have logins too and shouldn't take numbers. A member keeps theirs for good,
  even if earlier members leave.
- **Why the customer record stays.** It isn't there for old trips. It's how a trip has a
  person before that person has an account: a phone or Instagram inquiry, a staff-made
  quote, a marketplace lead, a texted-code booking. It also holds what's about the person
  rather than the login: Stripe's customer, text and marketing consent, a STOP reply. When
  they sign up, the record links to their login and their open trip shows in the app.
  Folding it into `user` would make every inquiry an account. The schema review
  (`docs/SCHEMA-REVIEW.md`) found the split sound.
- **Stored, not worked out.** Today's points are worked out from trips. That can't hold
  invite bonuses, redemptions, adjustments or expiry, so the ledger replaces it, and
  `features/profile/loyalty.ts` reads the ledger instead.

### 6.2 Keeping charter points right

- One use case, `syncTripPoints(tripId)`, runs inside the caller's transaction. It works
  out what the trip has earned (completed, and money kept after refunds), subtracts the
  trip's `CHARTER` lines already written, and writes the difference if it isn't zero. It
  can run twice and change nothing, so it's safe to call from anywhere.
- **It's called by:**
  - `completeTrip`, with the same `ctx`, so it's one transaction
  - recording a payment on a completed trip
  - refund and dispute syncs on a completed trip
- In the same call, a customer's first completed paid trip qualifies their referral, and
  writes both invite bonuses.
- **Safety net:** a nightly job step re-runs the sync for trips whose money changed and
  logs any fix it made.

### 6.3 Doors (`features/club/club.data.ts`) and the app's API

The routes below call the doors. Sign-in itself is Better Auth's own `/api/auth/*`.

| Route | Door | Who |
|---|---|---|
| `GET /api/v1/me` | `getMyClub`: member card, balance, pending, credit, stats | signed in |
| `POST /api/v1/me/join` | `joinClub({ referralCode? })` | signed in, not yet a member |
| `GET /api/v1/me/points` | `listMyPoints`, paged | signed in |
| `GET /api/v1/me/invites` | `listMyInvites` | signed in |
| `PATCH /api/v1/me` | `updateMyProfile`: name, phone, photo (the profile's own use cases) | signed in |
| `DELETE /api/v1/me` | `deleteMyAccount` (6.6) | signed in |
| admin person page | `getMemberPoints`, `adjustPoints`, `recordRedemption` | admins (`club: ["adjust"]`) |

### 6.4 Sign-in on the server

- Add Better Auth's Expo plugin: `@better-auth/expo` **1.7.7**, matching the installed
  `better-auth` 1.7.7.
- Add the app's scheme to `trustedOrigins`: `kosyachts://`, plus Expo's dev origin while
  developing.
- **Sign in with Apple:** Better Auth's `apple` provider, with
  `appBundleIdentifier: "com.kosyachts.app"`, so the app's native Apple sign-in is
  checked on the server. It needs the Apple Developer account for its keys.
- Doors read the session from the request's cookies (`getSession`), and the app's Better
  Auth client sends that cookie on every call, so today's doors work for the app
  unchanged. Check this first, with a route test.

### 6.5 The app

- **New libraries:** `better-auth/react` with `@better-auth/expo`'s `expoClient`;
  `expo-secure-store` (the session lives in the iPhone's keychain); later,
  `expo-apple-authentication`.
- **Tabs:** Boats and Club. The Club tab shows Join until you're a member.
- **Invite links:** `kosyachts.com/join/CODE` is a web page that explains the Club and
  remembers the code for a sign-up on the site. Opening the app straight from the link
  needs universal links (the Apple Developer account). Until then, people type the code
  when they join.

### 6.6 Deleting an account (App Store Guideline 5.1.1(v))

- Deleting removes the login and the membership: the `user` row goes, and
  `customer.user_id` is cleared by its foreign key.
- Trips, payments and receipts stay on the customer record, because the books need them.
- Unspent points are forfeited.
- The app asks twice before deleting, and staff can see it happened.

### 6.7 Tests

- **Pure:**
  - what a trip earns
  - the sync's difference
  - who qualifies an invite
  - balance, credit blocks and progress
  - member codes
- **Database:**
  - completing a trip writes its points once
  - a refund after completion takes them back
  - a referral qualifies once
  - a staff adjustment needs a reason
  - deleting an account keeps the trips
- **Routes:** each `/api/v1/me` route refuses someone who isn't signed in and returns only
  that person's data.

---

## 7. Fair play

- Points only come from money KOS kept.
- **An invite counts only for a new customer,** meaning someone with:
  - no earlier trips or bookings
  - not the referrer's email or phone
  - only one referrer
- An invite qualifies on a completed, paid charter, not on signing up. Fake sign-ups earn
  nothing.
- Every staff adjustment has a reason and a name, and goes in the event log.

---

## 8. Decisions for Aidan and Luke

| # | Question | Default the build uses |
|---|---|---|
| 1 | Points per dollar | 1 per dollar paid, on completed charters |
| 2 | What points are worth | 1,000 points = $50 off a charter (5% back) |
| 3 | Invite bonus | 1,000 points each, when the friend's first charter is completed |
| 4 | Points just for joining | None (it pays for nothing) |
| 5 | Level names, thresholds and perks | No names yet; show lifetime points and the member number |
| 6 | Founding members | The first 500 |
| 7 | Do points expire? | Not at launch |
| 8 | Count past charters at launch? | **No** (Aidan, 2026-10-31): points start at launch |
| 9 | Deleting an account forfeits points? | Yes |
| 10 | Launch open to everyone, or invite-only first? | Open, with the Founding mark as the pull |

---

## 9. Later: the paid membership

- `club_member.plan` gains paid plans, and perks become settings per plan. Ideas that
  would sell in Miami:
  - no service fee
  - booking Saturdays before the public
  - member prices and member-only boats or events
  - a personal concierge line
  - the first look at last-minute deals
- **Sold on kosyachts.com** through Stripe subscriptions (Stripe already takes KOS's
  payments). The app shows the plan and its perks. Check Apple's rules on in-app sales and
  links to outside payment before building it.
- Nothing in phase 1 changes for this: perks read from the plan.

---

## 10. After phase 1

1. **Book and pay in the app,** and spend credit at checkout. This needs the PaymentIntent
   path (`docs/MOBILE.md` section 4).
2. **Guest invites to a trip,** points for coming along, and push notifications for
   member deals.
3. **TestFlight, then the App Store** (`docs/MOBILE.md` section 4, phase 6).
4. **Messaging.**

**What Aidan sets up meanwhile:** the D-U-N-S number, then the Apple Developer account for
Kings of the Sea Management LLC. Sign in with Apple, push notifications, universal links
and TestFlight all need it.
