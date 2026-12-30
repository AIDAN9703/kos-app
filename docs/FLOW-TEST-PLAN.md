# Booking flow test plan

Every way a booking can be made, and everything that can happen to it afterwards, as a
walk-through to tick off before showing the redesign to Luke. It runs on the trial copy
only (`~/kos-app`, branch `dev`, the trial database). Written 2026-11-11
from a read of the code; section 5 lists what that read found, so you know what to
expect when you reach it.

`docs/TRIAL-GUIDE.md` covers signing in, adding people and the portals in detail. This
plan covers bookings only and points there when it helps.

---

## 1. Before you start

- [ ] **Run it on port 3000.** `cd ~/kos-app`, `npm run dev`. If it says another
      port, stop whatever holds 3000 first: Stripe sends the guest back to
      `localhost:3000`, so on another port a payment never lands.
- [ ] **Two windows.** Yours, signed in as a super admin. A private window for the guest
      (and later the broker). Sign-in codes print in the `npm run dev` terminal.
- [ ] **Use brand-new guests** (`you+guest1@gmail.com`, `you+guest2@…`). A guest copied
      from the old app may carry an old Stripe id, and their checkout could fail for
      that reason alone.
- [ ] **Card:** 4242 4242 4242 4242, any future date, any CVC. No Stripe tool is needed:
      coming back from Stripe to the trip page records the payment.
- [ ] **Emails and texts** print in the terminal. Nothing reaches a real person.
- [ ] **Pick your boats:** one owner's boat (Trial Owner Co or Test Owner, TRIAL-GUIDE
      steps 21 to 23) and one KOS fleet boat. Turn **Instant book** on for one of them
      (boat page → Booking rules).
- [ ] **Automatic jobs don't run here.** Section 4 runs them by hand, last, because the
      first run also completes or closes every trial trip whose date has passed.

For each step, note: the page, what you did, what you expected, what happened, and
whether it's broken, wrong or taste (TRIAL-GUIDE section 10).

---

## 2. Every way a booking is made

### A. The guest books on the website

**A1. Request to book, on an owner's boat**
- [ ] Private window, signed out: home → search a place → open the boat → pick a length,
      a date, a start time and guests. The total is the charter plus the 3.99% service
      fee.
      Change the length after picking: the date, the start time and the guests stay.
- [ ] **Request to book** → the booking page opens straight away, signed out. Tick the
      terms → **Send request** → a sign-in pop-up (a drawer on a phone) → your email →
      **Email me a code** → type the emailed code (it prints in the terminal) → **Your details**
      asks a first name, last name and phone number → **Continue**. The request is sent
      without pressing the button again.
- [ ] The booking page reads **Request to book**: the boat, your trip, any add-ons, and
      the price card. Tick the terms → **Send request**. You land on the trip page:
      **Request sent**.
- [ ] Terminal: the guest's "request received" email, the owner's ask with its `/o/…`
      link, and the team alert.
- [ ] The guest's page in the Directory shows the phone number typed in the pop-up. Signed
      in with an account that has no phone (one made with Google, say), **Send request**
      asks for it first, as **Your phone number**.
- [ ] Yours: the trip is in Trips, **Requested**, with the owner line "Asked … · answer
      by …". The staff trip page shows "Terms accepted" with the date.
- [ ] Open the owner's link and answer **Yes**. The trip becomes **Quoted**, the date is
      held, and the guest's email with the link to pay prints.
- [ ] Guest: open the trip → pay the deposit (4242). Back on the trip page: "Payment
      received", with paid today, paid in total and what's left. The trip is
      **Reserved**.
- [ ] Reload that page: nothing is recorded twice.

**A2. Request to book, on a KOS fleet boat**
- [ ] The same as A1 on a fleet boat. No owner link goes out; the owner line reads
      "Owner not set up: call them and record their OK".
- [ ] Send the quote yourself from the trip page. The guest pays the deposit.
- [ ] **Record their OK** on the trip, then assign a captain → **Confirmed**, and the
      guest's confirmation prints.

**A3. Instant Book**
- [ ] On the Instant book boat, as a new guest: pick a time → **Reserve** → the booking
      page reads **Complete your charter** → tick the terms → **Pay** → the **Your
      details** pop-up (name, email, the emailed code) → Stripe opens for the total.
      Instant Book is paid in full (rule 8.2): there is no deposit choice.
- [ ] Across from the title a green badge reads **Reserved for** with a ten-minute
      countdown. It is not a hold yet: the time is held only once the guest presses Pay.
      At zero the page checks the time again and the countdown starts over.
- [ ] The trip page reads **Your date is reserved**. Admin: the trip is **Reserved** and
      the owner was asked after the payment ("The guest has paid…").
- [ ] Start one more and close the Stripe page without paying. Nothing shows in the
      guest's My trips or on the admin board. (The time stays held for about 35 minutes.)
- [ ] Book a date less than 7 days away: only full payment is offered.

**A4. The same time twice**
- [ ] With a trip Reserved on a boat, try to request or book the same boat and time as a
      second guest. The boat page shows the day or time as busy, and a forced attempt is
      refused, not double-booked.

**A5. With a discount code** (built 2026-12-23)
- [ ] Yours: **Marketing → Offers → New offer**: HOLIDAY, 10%, All customers, an end date.
      Read the example in the Summary, then **Create offer**, and **Copy link**.
- [ ] Guest: open the link. The boat search shows the line ("HOLIDAY: 10% off your charter.
      Book by …"), and so do a boat page and sign-up.
- [ ] Book with it: the code is already on the booking page, as its own line. The trip has
      the same line, and the offer's page counts it under Redemptions, then Bookings once
      it's paid.
- [ ] On another booking: apply a wrong code (it says why, the price stays), a right one,
      then remove it.
- [ ] Type a code and press **Pay** without **Apply**: nothing is booked at a price you
      weren't shown.
- [ ] With the booking page open, deactivate the offer from your window, then press **Pay**:
      nothing is booked, the page shows the new price and asks you to press again.
- [ ] An offer for Specific customers, signed out: "Sign in to use this code." Sign in by
      emailed code, and once by Google; it goes on for one of those customers only.
- [ ] The same booking by keyboard only, and at 375px wide.

### B. A question that becomes a booking (leads)

**B1. Website forms**
- [ ] Send each form signed out: the home page form, an experience page's form
      (`/experiences/watersports` with two activities picked, `/experiences/special-events`
      with an occasion, `/experiences/term-charters` with a length and a destination), and
      the question card on a boat that has no bookable rate.
- [ ] Each one: a thank-you (a toast on the home page, "Request sent" in place of an
      experience page's form), the guest's "we got your message" email and the team alert
      in the terminal, and a new lead under Trips → New.
- [ ] An experience page's lead names the experience as its Occasion ("Watersports", the
      event picked, "Term charter"), in the Leads table and in the team alert; the
      activities picked open its message ("Asked for: Jet skis, Tubing").
- [ ] Leave the terms box unticked, or the email empty: the form refuses, with the
      message beside the field.

**B2. Work the lead**
- [ ] Open the lead → write a reply → send. The reply shows on the lead and the email
      prints.
- [ ] **Build the trip** → the composer opens with the guest filled in → pick a boat and
      a time → **Send the quote**. The lead reads **Converted** and its page now opens
      the trip.
- [ ] On another lead: close it with a reason. It leaves the open list.

**B3. A lead you type in**
- [ ] **+ → New trip or lead**, a guest and no boat → **Save lead** (try the Phone
      source).

### C. Staff build the trip

**C1. Quote, and the guest pays by card**
- [ ] **+ → New trip or lead** → a new guest with an email → date, start, length, guests
      → a boat that shows a price → **Send the quote** (on an owner's boat the button
      reads **Ask {owner} and send**).
- [ ] The trip is **Quoted**; the Money card shows the hold and when it ends. Terminal:
      the guest's link, and the owner's ask.
- [ ] Guest (private window): open the link from the email → sign in with that email →
      the trip shows → tick the terms → pay the deposit → **Reserved**.
- [ ] Later, as the guest: pay the balance from the same page. Nothing is left to pay.

**C2. Save draft, send later**
- [ ] The same, but **Save draft**: the trip is **Requested**, nothing is held, nothing
      is emailed. Then send the quote from the trip page.

**C3. Paid by Zelle, cash, check or wire**
- [ ] On a Quoted trip: **Record payment** → Zelle → "The deposit, $…" → save. The trip
      is **Reserved**, the receipt prints, and the guest's trip page shows the payment.
- [ ] Record the rest. Try an amount under the deposit on a fresh quote: the trip stays
      Quoted.

**C4. Pay later**
- [ ] On a Quoted trip, the ⋯ menu → reserve without payment, with a reason. The trip is
      **Reserved** with nothing paid.

**C5. A Boatsetter, GetMyBoat or Bach booking**
- [ ] New trip with the source set to Boatsetter (or GetMyBoat, or Bach): no service fee, and
      Assigned to stays with the team. Save, then record the platform's payout as the
      payment → **Reserved**. No receipt goes to the guest.

**C6. Several boats, or two days**
- [ ] On a saved trip: **Add a boat** (a second boat, then the same boat on the next
      day). One price, one payer; each boat has its own owner line and captain.
- [ ] Drop one boat again: its price lines go.

**C7. A discount code**
- [ ] New trip: type a code in the **Code** box beside Discount. It says what it takes off;
      a wrong one stops the save. Send the quote: the code is its own line.
- [ ] On the trip page, open the price editor: take the code off, then put it back. Record
      a payment: the code now shows with the reason it can't change.
- [ ] The test broker's composer has no Code box.

### D. The broker

(TRIAL-GUIDE section 5 has the full walk; the booking parts are below.)

- [ ] As the test broker: add a client → **Trips → +** → quote that client → the trip is
      theirs. Admin: Assigned shows the broker with a Broker tag.
- [ ] The broker can't discount, can't price under the boat's rate, and can't find a
      guest who isn't their client.
- [ ] Admin records the deposit: the broker's Earnings shows the commission as an
      Estimate.
- [ ] The client sends the home page's form with their own email: the lead lands with the
      broker.
- [ ] Admin logs a phone trip for that client: it goes to the broker.

### E. Can't be tried on a laptop

- Leads that arrive by email from Boatsetter and GetMyBoat (they need the live mail
  hook).
- A bank debit clearing or failing, a refund made in Stripe's own dashboard, a
  chargeback (they need Stripe's events). Bank debit is off in Stripe since 2026-12-26,
  test mode too (rule 8.3), so that one can't be tried on the dev site either.

---

## 3. Everything that happens to a booking afterwards

Use the trips from section 2. Unless it says otherwise, you're the admin on the trip
page.

**M1. The owner's answer**
- [ ] Answer **Yes** from the `/o/…` link; on another trip use **Answer for** (by phone
      or by text, with a note).
- [ ] On an unpaid quote, answer **Can't do it**: the hold is released. **Offer another
      boat**, pick one, then send the quote again.
- [ ] On a paid trip, answer **Can't do it**: the trip stays Reserved, Needs you shows
      "… can't do KOS-…" with **Offer another boat**.
- [ ] **Ask again** on a trip whose owner hasn't answered: the old link stops working.
- [ ] Owner portal (**Open as owner**): the request shows on Overview and Charters with
      the guest and the trip price.

**M2. Captain and crew**
- [ ] **Assign captain** on a Reserved trip whose owner said yes → **Confirmed**; the
      guest's confirmation and the captain's sheet print.
- [ ] A captain with no licence date is refused. A captain already on another trip at
      that time is refused.
- [ ] **Add crew**. Sign in as the captain and as the crew member: each sees the trip.
- [ ] Take the captain off again.

**M3. Change the trip**
- [ ] On a Confirmed trip, change the start time: it goes back to **Reserved**, the owner
      is asked again, the guest and the captain are told.
- [ ] Change the guest count and the length. Move it to a time when the boat is busy: a
      message, not a crash.
- [ ] **Change boat** on a Reserved trip: the new owner is asked, and the owner's pay
      follows the new boat.

**M4. Change the price**
- [ ] Add an add-on and a discount on an unpaid quote: the total and the deposit change.
- [ ] Raise the price on a paid trip: the guest's page shows the difference to pay;
      **Send link** from Money → To collect, and pay it as the guest.
- [ ] Lower the price on a paid trip: the trip shows as overpaid until a super admin
      refunds the difference.

**M5. The quote's clock**
- [ ] **Extend** the hold on a quote. Send the quote again.

**M6. Lost, and back**
- [ ] **Mark lost** on a quote, with a reason: the date is free again, and the guest's
      pay link no longer works. **Reopen** it.

**M7. Cancel and refund**
- [ ] As a plain admin: cancel a paid trip. Nothing is refunded.
- [ ] As a super admin: **Cancel and refund** part of the money on an owner's boat, and
      set the owner's pay in the same dialog. The date is free, the guest's email
      prints, the refund shows on the trip, and Money → To pay shows the owner's amount.
- [ ] Refund without cancelling (a goodwill refund): the trip stays as it was.

**M8. Fix a payment typed wrong**
- [ ] Record a Zelle payment with the wrong amount, then correct it.

**M9. Messages**
- [ ] Guest writes on the trip; the admin's Messages shows it; answer; the guest sees it
      within a few seconds (TRIAL-GUIDE section 7).

**M10. The guest's own page at each stage**
- [ ] In the private window, look at the trip while it's Requested, Quoted, Reserved,
      Confirmed, Cancelled and Lost. The headline and the one button should make sense
      each time.

**M11. Hand it to someone else**
- [ ] Reassign a trip to another admin. As a super admin, move a trip to the broker and
      back: the commission moves with it.

**M12. The calendar**
- [ ] Calendar: the trips show on their boats. Drag to block dates on a boat, then try to
      book into the block as a guest: refused.

---

## 4. The end of a trip, and the money out (do this last)

The jobs that finish trips run only on the live site. Here you run them by hand, and
the first run also completes or closes every trial trip that's already in the past.

- [ ] Make a short trip that has already ended: a staff trip dated today, a few hours
      ago, paid by Zelle, owner's yes recorded, captain assigned.
- [ ] In a terminal in `~/kos-app`:
      `export CRON_SECRET=…` (the value in `.env.local`), then
      `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/tick`
- [ ] That trip is **Completed**, and the guest's thank-you prints. Unpaid quotes dated
      in the past are **Lost**.
- [ ] Mark another ended trip **No-show** from its ⋯ menu.
- [ ] **Owner's pay.** Money → To pay: a Zelle owner's row → **Mark sent**. A
      direct-deposit owner's row → **Release** (super admin), then
      `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/owner-payouts`.
      A new payout account must be **Approved** first (TRIAL-GUIDE step 26).
- [ ] **Broker's commission.** Money → Commissions: the completed trip reads Owed →
      **Mark paid**. The broker's Earnings shows Paid.
- [ ] Money → Financials, and **Export CSV**: the totals match the trips you made.

---

## 5. What the code read found (2026-11-11)

**The verdict: it isn't broken.** No way of making or managing a booking fails to
complete. The type check is clean, and all 2,567 unit tests pass. The database tests,
which run the real booking, payment, owner, refund and payout flows against a throwaway
copy of the trial database, pass 344 of 345; the one that fails is the test's own
assumption (it searches for a guest by name and the search also returned guests left by
earlier tests in the same run), not a fault in the app. The three old payment
bugs that still apply are fixed in the rebuild (the payout run paying old charters
again, a boat swap paying the wrong owner, a reload of the payment page undoing a
dispute); the fourth, a cancelled party still being charged, can't happen because
there are no parties any more.

What follows completes but ends up wrong, or is worth knowing before a demo. "Read in
the code" means I opened the code myself; the others come from the review and haven't
been reproduced by hand.

**Seen in a demo: fixed 2026-11-12**

| # | Where | What was wrong | Now |
|---|---|---|---|
| 1 | Search → Filters | **Cabins** and **Bathrooms** changed nothing. | Removed. |
| 2 | Search → Filters | **Amenities** matched nothing: the filter sent a short code and boats store free-text phrases. | Each amenity finds boats by the words they use ("Sound system" finds "Premium sound system with Bluetooth"). A stopgap: a fixed list of amenities stored per boat is parked in BACKLOG section 10. |
| 3 | Search | Removing the place chip kept the results limited to that place. | The chip clears the place's name and its area together. |
| 4 | `/contact` | Placeholder address, a blank map link and a dead "Book a meeting" link. | The page and its form are gone. `/contact` opens the FAQ's last section, which has the team's phone and email. |
| 5 | Guest's My trips | A trip staff saved as a draft showed to its guest as "Request sent", with prices. | A draft is hidden from its guest (My trips, the trip page, Messages) until the quote is sent. |

The search page was rebuilt the same day (section 6).

**Quietly wrong**

| # | Where | What happens |
|---|---|---|
| 6 | New trip → Send by **Text** | For a guest who hasn't agreed to texts (every guest staff type in), nothing is sent, but the trip goes Quoted and the timeline says "Quote sent by text". A guest with only a phone number also can't open the link. |
| 7 | Cancel a trip | The captain is told only when an owner is told. On a KOS fleet boat, or with "Tell {owner}" unticked, the captain hears nothing. Read in the code. |
| 8 | Change boat | The captain stays on the trip and isn't told the boat changed. Mark lost doesn't tell the captain either. |
| 9 | Owner says no on an unpaid quote → Offer another boat | The new boat isn't held until the quote is sent again. |
| 10 | Cancel and refund everything | The owner's pay you set in the dialog may read "to decide" again straight after. Saving it once more on the trip clears it. Depends on timing; not reproduced. |
| 11 | Correct a mistaken payment | The trip stays Reserved with $0 paid, and Cancel then refuses ("mark it lost instead"). |
| 12 | Boat calendar | Two all-day blocks on days next to each other clash, because each is padded by the turnaround time. |
| 13 | No-show | The guest's page still thanks them for sailing. |
| 14 | Take a captain off a Confirmed trip | The trip stays Confirmed, and nothing warns that it has no captain. |

**Edge cases and things to know**

- Instant Book: pressing the browser's Back on Stripe's page leaves the guest stuck for
  about 35 minutes ("isn't available then"). Stripe's own back arrow is fine.
- The job that completes trips completes every ended Reserved trip, confirmed or not,
  paid in full or not, and thanks the guest.
- Owner's pay isn't held back when the guest never paid (a pay-later trip that has
  ended can be paid out).
- New trip: a mistyped email gives "Please check the highlighted fields" with nothing
  highlighted. Opening New trip from a boat's page leaves the button greyed out until a
  date is picked, without saying why.
- A broker who hits a busy date reads that the boat is busy, never the other trip's number
  (fixed 2026-12-20, PORTALS 5.1).
- A boat's "From $…" on the cards can be lower than anything bookable, when its
  cheapest rate is shorter than its minimum hours.
- Emails from Boatsetter and GetMyBoat: a lead made by the quick reader keeps only the
  name, date and guests, and any email from those sites (a payout notice, say) becomes
  a lead.

**Fixed while checking:** the home page search dropped what you typed if you pressed
Search without picking a suggestion. It now takes the first suggestion, and says "We
couldn't find that place. Try a city or town nearby." when there is none.

---

## 6. The search page, to check by hand (rebuilt 2026-11-12)

- [ ] **One search bar.** The pill from the home page (Where, Who, Search) is the bar in
      the top bar on every other page. On the results page it shows the place and group
      being searched.
- [ ] Change only the guests in the bar and press Search: the other filters stay.
      Empty the Where box and press Search: every place again.
- [ ] **Filters** (a dialog on a laptop, a sheet from the bottom on a phone): price,
      length, year, guests, boat type, amenities. Nothing changes until **Show boats**.
      Each filter that's on gets a chip in the bar; tapping a chip drops it.
- [ ] **Sort** and the **page links** keep every filter. A page link opened in a new tab
      opens that page with the same filters.
- [ ] **Show map.** A pin for each boat with its price; boats at the same dock share one
      pin ("3 boats"). Click a pin: its boats, each a link. Move the map: **Search this
      area** appears; press it, and the map stays where it is (it used to zoom out a
      step each time), the chip reads "Map area", and the heading names no place.
- [ ] On a phone, **Map** shows the map in place of the list, and **List** brings the
      list back. (Before, the switch did nothing on a phone.)
- [ ] A search with no boats offers Clear all filters, every place that has live boats,
      and a link to the home page's request form.
