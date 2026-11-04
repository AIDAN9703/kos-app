# Trying the new KOS app

A walk-through for Aidan and Luke, to try the redesign and write down what to change.
It runs on its own copy: branch `redesign` (the folder `~/kos-app-redesign`) and its own
test database. Nothing here touches the live site, real guests or real owners.

- **Email** goes to Resend's test inbox, never to the person. The dev server also
  prints each email's text in its terminal, links included.
- **Texts** are off. The terminal prints what would have been sent.
- **Payments** are in Stripe test mode. Use the card 4242 4242 4242 4242, any future
  date and any CVC.
- **The trial data is small:** 5 trips (2 Completed, 2 Lost, 1 Reserved), 224 boats
  (223 under KOS fleet), one owner with a boat of their own, and 3 brokers.

---

## 1. Run it and sign in

1. In Terminal: `cd ~/kos-app-redesign`, then `npm run dev`. Wait for "Ready".
2. Open `http://localhost:3000/sign-in` and type your email.
3. **The code doesn't reach your inbox.** Look in the terminal running `npm run dev`
   for a line like `[auth] sign-in code for you@example.com: 123456`, and type that
   code in.
4. You can ask for 3 codes in 10 minutes. After that, wait. A code to confirm an email
   (after a password sign-up, or profile's Verify) prints as
   `[auth] email confirmation code for …`. Changing your email in the profile (the
   pencil on Email) prints `[auth] email change approval code for …` (to your current
   address, when it's confirmed) and then `[auth] new email code for …`.
5. The admin is at `http://localhost:3000/admin`.

## 2. The owner portal and the broker portal

**As an owner (read-only).** People → Owners → open the owner with a boat (not KOS
fleet) → **Open as owner**. You see their portal as the owner sees it, in the site's
light look, for 2 hours. A banner
says Read-only, and every save is refused. **Back to admin** in the banner brings you
back.

**As a broker.** A broker quotes for their own clients only (BUSINESS-RULES 13), and
every new broker login is an outside broker. Sign in as the test broker
(`testbroker@gmail.com`, the code is in the terminal), or make one:
1. **+ → New person** → Staff, with the Broker role, using a second email of yours.
2. In **Money > Commissions**, find them under **Broker rates** and set a commission %
   with the pencil on their row.
3. Open a private window, sign in with that email (the code is in the terminal again),
   and go to `http://localhost:3000/brokers`.

A new broker starts with an empty list: their trips are the ones they make, and the
leads and trips the team assigns to them. Section 5 has what to try.

---

## 3. The admin

**The top bar.** Six pills, then search, +, the bell, the gear and your account.
Someone with more than one portal (admin and owner, say) gets a small arrow on the
name next to the logo: it switches between their portals. The account menu has the same
switches.

**Editing.** Every record edits in place, a row at a time: the pencil beside a value
opens just that row, with Save and Cancel. On a trip, the pencil on Guest pays opens
the price editor. There's no page-wide Edit mode any more.

| Page | Worth trying |
|---|---|
| **Today** | <ul><li>The hero's chips. KOS keeps opens Money > Report, Waiting on owners opens Trips.</li><li>Needs you, with Mine or Everyone, and each row's one button.</li><li>Next 7 days.</li></ul> |
| **Trips** | <ul><li>The lanes and the Next column. Open the Reserved trip: its money card, the owner line, and the timeline, where automatic steps carry an Auto chip.</li><li>On that trip, set Brought by to your broker. The card shows their commission as an estimate.</li><li>Cancel and refund on a test trip with a Zelle part you don't tick as sent. It waits in Money > To pay.</li></ul> |
| **Calendar** | <ul><li>Boats × days, with region, size and owner filters.</li><li>Find a free boat for a date, a start and a length.</li><li>Drag across a row to block dates.</li></ul> |
| **Boats** | <ul><li>The list's filters (Live, region, owner, Ask or Pre-approved, No rate).</li><li>A boat page: the calendar, rates with Fill nets, booking rules, To go live.</li><li>Change the owner with the Set owner sheet, and upload an insurance policy.</li></ul> |
| **People** | <ul><li>The pills: Everyone, Guests, Owners, Crew, Brokers, Staff, Mailing list. Everyone is people only; Owners lists the owner businesses, with a People column naming each team, and its + is New owner.</li><li>A person's page: the role chips beside the name, the copyable email and phone, Login details' Access row, and the Activity panel on the right with its Trips pill.</li><li>The owner face: Money, the payout rows, Mark sent, Open as owner, and the Team names that open each person.</li></ul> |
| **Money** | <ul><li>To collect: Send link and Copy pay link.</li><li>To pay: Send by Zelle, Going automatically, Waiting on a decision (Use $X), Problems.</li><li>Commissions: the payroll month with its arrows, one panel per broker, and Broker rates on the right (change a rate, then look at that broker's Activity). Report: the three statements, then Export CSV.</li></ul> |

**The gear (Settings).** Business rules, Add-ons, Campaigns, Blog, Regions and
Automations.
- Regions: a region with live boats can't be turned off, and the switch says why. A
  region that's off refuses new trips, leads and boats.
- Automations lists each job's last run. Here every job reads "Not scheduled here",
  because the automatic jobs run only on the live site.

**+** has New trip or lead, New boat, New owner and New person. New owner still opens
the old sheet (section 6).

**Search** (Cmd+K). Try a trip number, a guest's name, a boat, or an amount like
`$1,250`. Its last row, Ask KOS, opens the assistant with your question typed in.

**The bell** shows Needs you's Now and Today rows. Its badge is red when something is in
Now.

---

## 4. The owner portal (Open as owner)

| Page | Worth trying |
|---|---|
| **Overview** | <ul><li>Waiting on you, Coming up and Needs attention.</li><li>The 4-week outlook.</li></ul> |
| **My boats** | <ul><li>A boat's Calendar. A trip waiting on the owner's answer shows as "Owner asked".</li><li>Rates and rules, with "Ask me before each booking".</li><li>Listing, with the insurance policy.</li></ul> |
| **Charters** | <ul><li>Requests, Upcoming, Past and Cancelled.</li><li>A charter page, and Tell KOS (refused here, since the view is read-only).</li></ul> |
| **Earnings** | <ul><li>Next payout, by month and by boat.</li><li>Download a monthly statement.</li></ul> |

**The owner's answer link.** That owner's boat asks before each booking. Make a New trip
on it and press **Ask {owner} and send**. The terminal prints the owner's email with its
`/o/…` link. Open it to answer yes or no, as the owner would. Their answer shows on the
trip page.

---

## 5. The broker portal

| Page | Worth trying |
|---|---|
| **Trips** | <ul><li>One list of their own trips and leads: no Mine · Unassigned · All pills, no Claim and no Assigned column.</li><li>New trip or lead from the round +: pick a boat, see the price from its rate, add an add-on, and **Send the quote**. There's no Discount, Brought by, Assigned to or "I already have the owner's OK", and a charter typed under the boat's rate can't be saved.</li><li>The guest box finds only their own clients. Type the email of a guest who isn't theirs and save: it says "Already a KOS guest. Ask the team to add this trip for you." and makes nothing.</li></ul> |
| **A trip** | <ul><li>Until it's booked (Requested or Quoted): change the details, the boats and the price, add a note, send the quote again.</li><li>No Record payment, Answer for the owner, Ask again, Captain or Crew, Discount, Mark lost, No-show, Reopen or Cancel. The owner line reads "the owner", and "The KOS team confirms with the owner." while an answer is out.</li><li>Once it's booked: no pencils. Email or Text to the guest, and the pay link, still go.</li></ul> |
| **Calendar** | <ul><li>Every trip but their own reads "Booked" or "Held", with no guest. No owner filter.</li><li>Find a free boat.</li></ul> |
| **Earnings** | <ul><li>Owed to you, Paid this year and Your rate.</li><li>A row per trip: Estimate, Owed or Paid.</li></ul> |

No owner's name shows anywhere in the broker portal. Search finds only the broker's own
trips and leads. The bell lists only what they can do themselves on their own: a lead or
a trip request to answer, a quote about to lapse, a balance that's overdue.

---

## 6. Not built, or waiting on a decision

**Waiting on you** (BACKLOG, "Waiting on Aidan"):
- whether the owner contact follows the main owner. Until then, the owner's Contact
  details and Notifications aren't in their account menu.
- what + → New owner should open
- whether Fill nets should mark the rates it fills "Set by hand"
- whether to keep the extra code renames
- the commission on a cancelled trip (with Luke). Built as: the broker's rate on what
  KOS kept after refunds.
- Luke's list: moving boats to their owners, trip 1003's payout, the 7 boats with no
  rate
- Undo after a Needs you action
- the night pass's calls (2026-10-30): the light owner portal, deleting a login, what
  a broker preview shows, where a record's hero buttons go, one set of words across
  pages, and the data to clean with Luke. `docs/SCHEMA-REVIEW.md` answers whether the
  schema makes sense.
- the sign-in review's calls (2026-10-30): holding Zelle payouts after an owner changes
  their Zelle, turning Neon Auth off, and the small cleanup migration. (The "Confirm my
  email" link is gone: an email is confirmed by a code typed while signed in. A password
  sign-up shows that step right away, with Later; profile's Verify opens it too.
  Changing your email is by code as well: your current address's code first when it's
  confirmed, then the new address's.)

**Not built yet:**
- on To collect: Last reminder, Bank payments clearing, and Paid but the dates were
  taken
- a daily bell row when Stripe's balance is short (it shows only on To pay)
- a different commission rate for one trip
- Download statement on the admin's owner face
- the charter page's "Time changed" lines

**Can't be seen here:** the automatic jobs (reminders, escalations, closing old leads,
late-job warnings) run only on the live site. Real texts are off.

---

## 7. How to write notes

For each thing you notice, write down:
- [ ] **the page** (the address, or "Money > To pay")
- [ ] **what you did** (clicked, typed, on a phone or a laptop)
- [ ] **what you expected**
- [ ] **what happened** (a screenshot helps)
- [ ] **how much it matters:** broken, wrong, or just taste

Phone or laptop matters: say which, or try both.
