# The KOS Yachts iPhone app

_Status: **a trial.** Phase 1 (browse) was built 2026-10-30. Sign-in and the profile
(the first part of phase 2) were built 2026-10-31 to see how they look and feel. The app is
in `~/kos-mobile` (its own git repo, on Aidan's Mac only so far). It reads the API on
branch `dev`. That API has been live since the switch-over night of 2026-12-22, but the
app has only ever been run against the web app started on your own Mac (`npm run dev`)._

**What phase 1 does:** browse the boats. A list of live boats with a region filter, and
a page per boat with its photos, rates, what's included, specs and an availability
month. Booking stays on the website: the boat page's **Book on kosyachts.com** button
opens the boat's web page in an in-app browser. Sign-in and the profile came next
(section 4, phase 2). No booking or payments in the app yet.

How to run the app is in `~/kos-mobile/README.md`.

---

## 1. Decisions

| Choice | What we did | Why |
|---|---|---|
| How the app is built | **Expo** (React Native, TypeScript, Expo Router), SDK 58 | The same TypeScript as the site. Better Auth and Stripe both support it. Android later from the same code. |
| Not a website wrapper | A real native app that reads JSON | Apple rejects apps that are only a website in a frame (App Review Guideline 4.2). |
| Not native Swift | — | A second language and codebase for a small team. |
| The API | Plain JSON under `/api/v1/…`, public, read-only | Versioned from day one: an app on someone's phone can't be updated the moment the site changes (section 2.4). |
| What the API returns | Only what the public boat pages show | The API is public. A pure mapper copies each field by name, so a new boat column never reaches the app by itself. |
| Where the data comes from | The public pages' own doors | One answer for "what does this boat cost": the list reuses the search page's query, the boat reuses `getPublicBoat` and `getBoatBookingOptions` (the booking form's prices). |
| Prices | All in (charter, cleaning, service fee), integer cents | Rule 4.1, as the site shows them. The app formats them as the site does. |
| Calendar | The existing `GET /api/boats/[id]/calendar` | It already gives day statuses on the boat's clock, with no names or reasons. |
| Booking | On the website, for now | Phase 4 brings it into the app (section 4). |
| Look | Night navy, like the site's navy bands | Canvas `#0b1722`, cards a step lighter, warm-white text and main buttons, gold only for the Club, the white crest, Montserrat (`src/theme.ts`). |
| App identity | "KOS Yachts", bundle id `com.kosyachts.app`, URL scheme `kosyachts://` | The brand name in all copy. The scheme is for sign-in and payment returns later. |

---

## 2. The API

All three routes are public, read-only and need no session. Errors are
`{ "success": false, "error": "…" }` with a status code. Money is integer cents (USD).

### 2.1 `GET /api/v1/boats`

Live boats, featured first (the id breaks ties, so pages never repeat a boat), one
page at a time.

| Query | Meaning |
|---|---|
| `region` | The id of one of the regions the answer lists, `miami` for example. Empty means all. |
| `guests` | Boats that take at least this many guests (1–500). |
| `page` | From 1. Default 1. |
| `pageSize` | 1–50. Default 20. |

```json
{
  "boats": [
    {
      "id": "10cebcba-…",
      "name": "70ft Sunseeker",
      "title": "70ft Sunseeker",
      "photo": "https://ik.imagekit.io/…/boat_….jpg",
      "region": { "id": "miami", "name": "Miami" },
      "location": "Miami Beach Marina",
      "guests": 13,
      "lengthFt": 70,
      "instantBook": false,
      "fromCents": 363965
    }
  ],
  "page": 1, "pageSize": 20, "total": 173, "totalPages": 9,
  "regions": [{ "id": "miami", "name": "Miami", "boatCount": 156 }]
}
```

- `regions` lists the regions that are switched on and have live boats, in their
  order, with their live boat count before any filter: the app's filter pills.
- `fromCents` is null when the boat has no rate yet ("Ask for a price").
- `region` takes only the ids `regions` lists. Staff add regions and switch them on and
  off, so read them from the answer and never keep a fixed list in the app. Any other,
  one that's off or has no live boats included, is a 400 that names the ones there are.
- A bad filter is a 400 that names the field:
  `{ "success": false, "error": "Pick a region: …", "fieldErrors": { "region": ["…"] } }`.

### 2.2 `GET /api/v1/boats/[id]`

One live boat, as its page shows it. A boat that isn't live (or doesn't exist) is a 404.

```json
{
  "id": "10cebcba-…", "name": "70ft Sunseeker", "title": "70ft Sunseeker",
  "description": "Step into elegance…", "category": "YACHT",
  "photos": ["https://…/main.jpg", "https://…/2.jpg"],
  "region": { "id": "miami", "name": "Miami" }, "location": "Miami Beach Marina",
  "guests": 13, "lengthFt": 70, "sleeps": null, "yearBuilt": null,
  "make": "Sunseeker", "model": "70 Manhattan / Predator",
  "included": { "crew": true, "fuel": false, "features": ["Expansive flybridge", "…"] },
  "instantBook": false, "bookOnline": true, "fromCents": 363965,
  "rates": [{ "id": "…", "label": "4 hours", "unit": "HOUR", "quantity": 4, "priceCents": 363965 }],
  "cleaningFeeCents": null, "minRentalHours": 4,
  "webUrl": "https://www.kosyachts.com/boats/10cebcba-…"
}
```

- `rates` are the booking form's lengths, each priced before the service fee (charter
  plus cleaning, BUSINESS-RULES 4.1), exactly as the boat page offers them. `fromCents`
  is the same kind of price. They're empty when `bookOnline` is false: the page shows a
  question form instead (no region, insurance lapsed, or no rate).
- `included.crew` is the page's "Captain and crew selection included" line: always
  true. The app must use those words, never "captain and crew included" (4.2a).
- `webUrl` is built from `NEXT_PUBLIC_BASE_URL` (`getBaseUrl`), so a dev server links
  to itself.

### 2.3 `GET /api/boats/[id]/calendar?month=YYYY-MM`

Already there for the booking form. Each day of the month from today on, on the
boat's clock: `available`, `partial` or `busy`. Days before today aren't returned.
Busy time only: no names, kinds or notes (ARCHITECTURE 5.6).

### 2.3a Signed in: `GET` and `PATCH /api/v1/me`

The person the session belongs to, as the website's profile (My trips, KOS Club, settings) shows
them. It's built from the same doors and helpers (`getMyAccount`, `listMyTrips`,
`summarizeLoyalty`, `buildOverview`, `profileCompletion`), so the app and the site always
agree. Signed out is a 401.

- **`GET`** returns: name, email (and whether it's confirmed), phone, photo, home city,
  about you, member since, KOS Points (balance, pending, credit ready, progress to the next
  block), trip stats, the next booked trip, and the profile checklist. Never roles, staff
  flags or anyone else's data.
- **`PATCH`** takes any of `firstName`, `lastName`, `phoneNumber`, `city`, `bio`, through
  `updateMyAccount` (the profile settings' own door, with its rules: a new phone is
  unconfirmed until it's verified again). Anything else is refused with a 400, not ignored.
  The email changes with codes and the photo is an upload, so both stay on the website.
- **The session:** the app's Better Auth client keeps the session cookie in the iPhone's
  keychain and sends it in the `Cookie` header. The doors read the person from it, as they
  do for the website.

### 2.4 Rules for changing the API

- **Never returned:** owner names or accounts, owner pay (nets, markup, payouts),
  insurance, registration, boarding details and parking (they can hold a gate code),
  staff and owner notes, review notes, policy numbers (service fee and deposit rates),
  anything admin-only. `features/boats/domain/boat-api.test.ts`
  fails if a boat's private fields reach the output.
- **Adding a field** to v1 is fine (old apps ignore it). Removing or renaming one,
  or changing what a field means, is a new version (`/api/v2/…`), and v1 stays up
  until the App Store's live version no longer reads it.
- The app keeps a copy of the types (`~/kos-mobile/src/lib/api.ts`). Change both
  together.
- No caching headers or rate limit yet. The site's public pages have neither
  either. Add a short CDN cache (`s-maxage`) before the app goes public.

### 2.5 Where the code is

| File | What it does |
|---|---|
| `app/api/v1/boats/route.ts` | The list route: calls `listLiveBoats` |
| `app/api/v1/boats/[id]/route.ts` | The boat route: composes `getPublicBoat`, `getBoatBookingOptions` and `getRegionChoices` (doors never call doors, so the route does) |
| `features/search/search.data.ts` | `listLiveBoats`, the list door, next to the search page's `searchBoats`. It refuses a region its answer doesn't list. |
| `features/search/services/query-builder.ts` | `addRegionFilter` (also works on the search page: `?region=miami`, where a region that isn't there finds nothing) |
| `features/boats/boat-api.types.ts` | The JSON shapes, the contract with the app |
| `features/boats/boat-api.validation.ts` | The list's query (zod) |
| `features/boats/domain/boat-api.ts` | The pure mapper: page reads in, API shapes out |
| `features/boats/boat.service.ts` | Boat cards now carry `regionId` and `lengthFt` |
| `app/api/v1/me/route.ts` | The signed-in routes: `GET` and `PATCH` over the profile doors |
| `features/profile/me-api.ts`, `me-api.types.ts`, `me-api.validation.ts` | The person's JSON shape, made from the same helpers as `/profile`, and what `PATCH` accepts |
| `shared/lib/auth/auth.ts` | `kosyachts://` in `trustedOrigins` (section 4, phase 2) |
| Tests | `features/boats/domain/boat-api.test.ts`, `features/boats/boat-api.validation.test.ts`, `features/search/search.data.test.ts`, `app/api/v1/boats/boats-api.test.ts`, `features/profile/me-api.test.ts`, `features/profile/me-api.validation.test.ts`, `app/api/v1/me/me-api.test.ts`, `shared/lib/auth/auth.test.ts` |

---

## 3. The app (`~/kos-mobile`)

- **Screens:** `src/app/index.tsx` (the list: photo, name, region and marina, guests
  and length, "From $X", Instant Book badge, region pills, 20 a page as you scroll,
  pull to refresh) and `src/app/boats/[id].tsx` (swipeable photos, title and pills,
  Rates, About, What's included, Specifications, Availability, and a bottom bar with
  the "from" price and **Book on kosyachts.com**).
- **Data:** TanStack Query, cached a minute. The boat page shows the list's photo
  and name at once while the rest loads.
- **API address:** `EXPO_PUBLIC_API_URL`, default `http://localhost:3000` (the iOS
  Simulator reaches the Mac's localhost). A real phone needs the Mac's network
  address, or a deployed server: kosyachts.com serves `/api/v1` since 2026-12-22.
- **Native project:** generated from `app.json` (`npx expo prebuild`), not committed.

---

## 4. Next phases

Each phase ends in something Aidan and Luke can use in the simulator or on their own
phones through TestFlight.

**The order changed on 2026-10-31.** The app is the KOS Yacht Club (`docs/CLUB.md`):
first Join the Club (sign-in, member card, points, invites), then booking and paying in the
app, then guest invites and push, then the App Store. Messaging comes last. The sections
below still hold for how each piece works.

### Phase 2: sign in (email code)

**Built as a trial (2026-10-31):** sign in or join, the profile, and editing it.

- **Sign-in in the app:** an email code, or a password. Same accounts as kosyachts.com.
- **A code only for an address that has an account (2026-12-30).** The website's code
  requests carry Vercel's bot check, which a native app can't, and anything can send the
  app's Origin. So a request with `Origin: kosyachts://` is sent a code only when the
  address already has a login; any other gets the same answer and no email
  (`answeredWithoutSending` in `auth.ts`; ARCHITECTURE section 9). A new guest joins on
  the website first. Before the app is public it needs a proof of its own (Apple's App
  Attest, Play Integrity on Android), and then a new email can make the account in the
  app again.
- **The app's client:** Better Auth's `expoClient` (`@better-auth/expo/client`) with
  `expo-secure-store`, so the session lives in the iPhone's keychain. Every call carries
  `Origin: kosyachts://`.
- **The server:** `kosyachts://` is in `trustedOrigins`. React Native sends no Origin of
  its own, and Better Auth refuses a signed-in request without one ("Missing or null
  Origin"). The app can set Origin; a browser can't fake this one.
- **No redirects to the app.** Better Auth checks redirect addresses (`callbackURL`,
  `redirectTo`, `errorCallbackURL`, `newUserCallbackURL`) against the same list, so
  trusting the app's origin would also let a password reset be asked to land on
  `kosyachts://…` with its token attached. `beforeAuthHook` refuses any of them that
  points at the app (`redirectsToMobileApp` in `auth.ts`). The app asks for none today
  (it signs in by code or password). Google or Apple sign-in in the app would need a
  `kosyachts://` callback: allow that one path then, never the password reset.
- **Not used: `@better-auth/expo`'s server plugin.** Installing it would move Better
  Auth's own packages (its peers want a newer core), its OAuth proxy
  endpoint redirects to any https address, and its only other job, copying an
  `expo-origin` header into Origin, broke inside Next's request object (a 500). Add it,
  pinned, only if the app gets Google or another OAuth sign-in, with the proxy path in
  `disabledPaths`.
- **The profile:** `GET` and `PATCH /api/v1/me` (section 2.3a).
- **In development**, a code email goes to Resend's test inbox, not to the person. The code
  is printed in the web server's terminal and in `.next/dev/logs/next-development.log`.

Still to do in this phase:

- **Sign in with Apple** (needs the Apple Developer account). Leave Google out of the app at
  first: offering it means offering Sign in with Apple too (Guideline 4.8).
- **Deleting an account** from inside the app (Guideline 5.1.1(v)). Deleting the login
  keeps the customer record and its trips (`customer.user_id` is cleared), which the books
  need.
- **The line about marketing email** (since 2026-12-23 the website has it by the button):
  "By continuing you agree to our Terms and Privacy Policy, and to offers and news by
  email. Unsubscribe anytime." An account made in the app gets offers and news like any
  other (BUSINESS-RULES 14.2), so its sign-in screen has to say so too.
- **The photo:** an upload from the camera roll (the website's upload flow).
- **Staff** can sign in, but the app is for guests. Their portals stay on the web.

### Phase 3: My trips

- The trip list and trip page from `/profile`, read-only: dates, boat, guests, what
  was paid and what's due, the receipt.
- Reuses the doors behind the web's My trips (`features/trips/my-trips.*`).
- "Pay the balance" opens the website at first.

### Phase 4: book and pay

- **Quote and book in the app:** pick a length and date (the calendar API), see the
  all-in price (the boat quote door, `BoatQuote`), then book: Instant Book or a request.
- **Paying:** Stripe's iOS payment sheet (`@stripe/stripe-react-native`), with cards
  and Apple Pay. No bank accounts: bank debit is off since 2026-12-26 (BUSINESS-RULES
  8.3), so the phase 4 PaymentIntent takes the site's
  `STRIPE_PAYMENT_METHOD_CONFIGURATION`.
- **No in-app purchase.** Apple's in-app purchase is for digital goods. A charter is a
  real-world service, which apps must charge for outside it (Guideline 3.1.3(e)), so
  Stripe is right and Apple takes no cut.
- **One thing to build first:** today every payment is a Stripe Checkout Session, and
  the webhook fulfills on `checkout.session.completed` (ARCHITECTURE 4.1–4.2). The
  payment sheet works on a PaymentIntent instead. So phase 4 needs a PaymentIntent
  checkout that ends in the same fulfill use case (deposits, holds, refunds and the
  event log stay one path). Until then, the app can open the existing Stripe
  Checkout page in the in-app browser and come back to the app through
  `kosyachts://`.
- **Apple Pay** needs an Apple Pay merchant id and certificate, under the Apple
  Developer account (phase 6).

### Phase 5: messaging and push notifications

This is a new feature, not a port: today KOS writes to guests by email and text
(Resend and Twilio, `features/messaging`), and replies arrive in a person's inbox.

- **Guest side:** a conversation per trip (or per inquiry before there's a trip), in
  the app, with push notifications when KOS replies.
- **Staff side:** an inbox in the admin portal: unread conversations, reply from the
  trip page, Needs action when a guest is waiting, and who on the team answered.
- **Push:** `expo-notifications` and Expo's push service, which needs an APNs key
  from the Apple Developer account. A table of device tokens per person, removed on
  sign-out.
- **Fallback:** a message the guest hasn't opened in the app after a while goes out
  by email or text, as today.
- **Owners** talk to KOS, not to guests (the concierge model), so owners aren't in a
  guest's conversation.

### Phase 6: TestFlight, then the App Store

1. **D-U-N-S number** for Kings of the Sea Management LLC, free from Dun & Bradstreet.
   It can take up to two weeks: start it first.
2. **Apple Developer Program** as an organization, under the LLC's legal name, with
   the D-U-N-S number and a kosyachts.com email ($99 a year). The App Store then shows
   "Kings of the Sea Management LLC" as the seller.
3. **App Store Connect:** create the app (bundle id `com.kosyachts.app`).
4. **Build and upload** with EAS (`eas build`, `eas submit`), then **TestFlight** for
   Aidan, Luke and the team.
5. **The listing:** screenshots, description, the privacy questions (what the app
   collects), a privacy policy URL, a support URL, and a demo account for Apple's
   reviewers once there's sign-in.
6. **When to submit:** a browse-only app risks rejection as too thin (Guideline 4.2).
   Submit once phases 2 and 3 are in, or 4.

Android comes from the same code: a Google Play developer account (also as the LLC)
and the same EAS build.

---

## 5. Open questions

- Where a test build of the app points. The dev site (`dev.kosyachts.com`) is a deploy of
  `dev`, but it sits behind Vercel's sign-in (APP-STATE 16.1), so the app can't reach it
  as it is: open `/api/v1` there, or run the API on this Mac.
- What deleting an account does to past trips and payments (phase 2).
- Whether brokers or owners get anything in the app, or stay on the web.
- Who answers in-app messages, and in what hours (phase 5).
