# KOS Yachts business rules

_Status: **For Luke's sign-off** (updated 2026-12-30). Written from Aidan's answers in
`BUSINESS-MODEL.md`. The new app is built on these rules and has been live since
2026-12-22, with discount codes (4.4) and Marketing (14.2, 14.6 to 14.8) since 2026-12-23;
the welcome email (14.6) is off until someone turns it on. Where a rule is still open, the app uses the default
shown, and section 16 lists every one for Luke to confirm or change._

**How to read it**
- Rules are numbered (3.2, 8.1) so you can point at one.
- ❓ A number or choice Luke still has to confirm. The app is built with the default
  shown. Most of these are settings, so they can change later without new code. All of
  them are listed in section 16.
- ⚖️ Needs a lawyer or an accountant (also in section 16).

---

## 1. What KOS sells
- **1.1** KOS Yachts sells **crewed** boat charters. Every boat on every trip has a
  licensed KOS captain. No self-drive.
- **1.2** KOS is the seller: the guest pays KOS, and KOS pays the owner. (Bookings made
  on Boatsetter or GetMyBoat are the exception; see 5.4.)
- **1.3** **Concierge first.** KOS runs the bookings for every boat. Owners can use the
  owner portal, but they don't have to, and most won't.
- **1.4** A trip lasts a few hours, a full day, several days, or a week (term charters on
  the bigger boats).
- **1.5** **Regions** are the areas KOS charters in. A super admin adds, renames and
  switches them on or off in Settings > Regions. Each has one time zone, and the months
  its boats go out (none set: all year). The first four are Miami, Chicago, Connecticut and
  Greece. The Hamptons, the Bahamas and the Dominican Republic are in the list too, added
  switched off ❓ (#18).
  - Each boat is in one region, and its trips are shown and run in that region's local
    time. A region's time zone is fixed once it has a boat or a trip, and moving a boat to
    another region never changes a trip's time (3.1).
  - A region that's off takes no new trips, leads or boats; what's already there carries
    on. One with live boats can't be switched off.
  - **Whose clock.** Guests and owners always see the time zone beside a trip's time or
    their deadline ("10:00 AM EST"). The team sees it only when the boat's clock isn't
    Miami's. A deadline the team acts on, and when something happened, is on the team's
    clock, which is Miami's.
  - Prices are in US dollars; Greece ❓ (euros?).

## 2. The people
- **2.1** **Customers.** Everyone KOS deals with has one customer record: guests,
  people who only asked a question, corporate clients, and the marketing list. It's
  found by email or phone, so a repeat guest is recognized. Someone KOS has only on the
  mailing list isn't counted as a guest until they sign up, ask or book (14.2).
- **2.2** **Accounts.** Asking a question needs no account. Booking or paying online
  needs one (Luke's rule).
  - Staff can set up a trip for a customer who has no account yet. The customer signs
    in with their email to see the trip and pay.
  - When staff record a payment (Zelle, cash, check), the guest doesn't have to sign
    in. They get an invite to see the trip in their account.
  - **Every guest account has a first name, a last name and a phone number** (Luke,
    2026-12-30, replacing D1's "the phone is optional"): KOS texts guests about their
    trip, so the number is on file from the start, not only at booking. A guest signs
    in any way they like (a code by email or text, Google, a password), then gives
    whatever their account lacks, once, before going anywhere else. An account made
    before this rule is asked at its next sign-in or booking. A name can be one letter.
  - A guest the team already has a name and phone for isn't asked again: their login
    takes them from their customer record the first time it's linked (by a proven
    email).
  - The number fills the guest's customer record when it has none, and never replaces
    one that's there (2.1). It isn't proven by a text, so signing in by text still
    needs one that is.
  - People who work with KOS (staff, brokers, owners, captains, crew) are set up by the
    team and aren't asked.
  - Signing in takes each person to their own place (2026-11-06): admins to the admin,
    brokers to the broker portal, owners to the owner portal, captains to their
    dashboard, crew to their Crew trips page, and everyone else to their profile.
    Someone with several goes in that order. A page they were on the way to (a booking,
    a trip link) comes first.
- **2.3** **Owners.** Every boat has its real owner on record, a person or a company.
  - Most owners will never log in: KOS manages their boats. Any owner can be invited to
    the portal at any time.
  - Setting up an owner asks for basic details only (2026-11-09, Luke's D1): a name, a
    contact email and phone. How they're paid can come later. With an email, they're
    invited straight away, and they can join by any way of signing in.
  - Everyone at the owner gets every booking request (Luke's A11): its Owners and
    Managers, and the company's contact email even after people join. Only Owners see
    the pay; the contact email and the text to the contact phone see it only while
    nobody has joined.
  - KOS is the owner of record for its own 2 boats, which have no owner pay.
- **2.4** **Staff.** KOS's own team, each at one level: Super admin (Aidan and Luke),
  Admin, Operations, Finance or Marketing (13.10, 13.13). Then brokers (sales, for
  their own clients). Any of them can also be a customer, a captain or crew. What each
  may do is section 13.
  - The team adds them, and captains and crew (2.5); nobody signs themselves up as
    staff, a captain or crew (Luke's D9). A super admin adds staff and brokers; a broker
    is added with their login and their commission % (2.6). Admins and Operations add
    captains and crew with basic details: a name and an email, and notes. Each new
    login is emailed how to sign in: with a code sent to their email. A password is
    optional (2026-11-06).
  - One login is the team's or a broker, not both: admins never earn (2.6).
- **2.5** **Captains and crew** are KOS employees, paid through payroll outside the
  app. The app records who's on each trip and what they cost KOS. A captain needs a
  license expiry on file before they can be put on a trip (12.2); making someone a
  captain doesn't ask for it.
  - **Stopping** (2026-11-06): someone who stops being a captain or crew comes off the
    upcoming trips they were on, after a warning that lists them. Each of those trips
    then needs a captain (or has one fewer crew), and a captain taken off is told. Their
    license and notes stay on file, so making them a captain again later is one step.
- **2.6** **Brokers** are outside sales people who bring their own clients to KOS
  (Luke, 2026-11-02). Only they earn a commission: the KOS team, admins included, never
  does. A broker needs a login to have clients and earn, and since 2026-11-06 every
  broker is added with one, and with their rate (a broker with no rate earns nothing).
  - **A guest is KOS's, or one broker's client.** A broker's new guest is their client
    from the start, and stays theirs: the guest's later trips and leads go to that
    broker too (5.2). Only a super admin moves a client to another broker or unlinks
    them (they're KOS's again), and that changes only the trips and leads that come
    after.
  - A broker earns a **commission out of KOS's revenue** (15.2) on each trip assigned to
    them. One broker at most earns on a trip. It never comes out of the owner's pay or
    the guest's price.
  - **How much** (Luke's B42, since 2026-11-10): a % of the **trip price**, about 10%,
    set per broker. The trip price is what the guest pays before tax, the service fee
    included (after a cancellation's refunds, what was kept). A broker can check it
    against the price they quoted, and it says nothing about KOS's margin. A commission
    worked out before 2026-11-10 keeps its old basis, a % of KOS's revenue, and says so.
  - It's worked out after any refund and paid after the trip, by Zelle. Direct deposit
    for brokers isn't built ❓. Every commission payment is recorded, like owner payouts.
  - **When it's fixed.** The broker's rate is frozen on the trip when it's booked, so a
    later change to their rate doesn't touch it. Until the trip is over, the commission
    is an estimate: the frozen rate times the trip price as it stands. It's
    locked when the trip is completed, and payable the day after the trip, from the start
    of that day on the team's clock, wherever the trip was. After that, a refund or a cost
    change doesn't move it.
  - **A cancelled trip** ❓: by default, the broker earns their frozen rate on what KOS
    kept after the refunds (less tax). It's locked at the cancel and payable the day after, and a
    refund that settles later still lowers it until it's paid. A lost trip pays none.

## 3. Boats
- **3.1** A boat belongs to one owner and one region. It can't be turned on for the site
  without a region and the place it leaves from.
  - **Moving a boat to another region** takes its open trips with it, and never changes a
    time. So it's refused while another boat is on one of those trips too (7.2), or when a
    trip's or a block's time would read differently on the new region's clock. The refusal
    names what to sort out first: trips to close or put on another boat, blocks to remove.
  - A boat with open trips can't be left without a region. Its insurance keeps the same
    last day after a move.
- **3.2** **Rates.** Each boat has rates for set lengths (2, 3, 4, 6 or 8 hours, a day,
  a week). Each rate has two amounts:
  - the **owner's net**: what the owner gets
  - the **guest price**: it starts at the net plus the boat's KOS margin %, rounded up
    to the nearest $5 ❓, and staff can override it

  KOS's own boats have a guest price and no owner net.
- **3.3** Staff can change the price on any single trip.
- **3.4** Owners in the portal can change their boat's details, photos, blocked dates
  and net rates. New rates apply to new trips only: trips already priced keep their
  prices. Staff get a notice, and there's no review queue.
  - If staff set a rate's guest price by hand, an owner's new net doesn't change it. The
    notice asks staff to check the margin.
  - A new boat an owner lists stays off the site until staff turn it on and set its
    margin. The owner says which region it's in, or Another location: that boat needs a
    region before it can be turned on.
- **3.5** The guest count can never be more than the boat's legal passenger limit ⚖️.
- **3.6** Minimum hours, advance notice, operating hours and turnaround time are set per
  boat and checked by the server, not only in the browser. A day is 24 hours, or until
  the same time the next day, so a one-day charter still counts as a day on the night the
  clocks go forward.
- **3.7** A boat with expired insurance can't be booked. It's covered to the end of its
  last day, on the boat's clock. Staff and the owner get a reminder before it expires.
- **3.8** **Boarding details and parking** can hold a gate code, so a guest gets them only
  once their trip is booked (Reserved, Confirmed, Completed), on the trip page and in its
  emails. They're never on the boat's public page, or in what the iPhone app reads about it.

## 4. What the guest pays
Every trip's price is a list of lines:

| Line | Rule |
|---|---|
| Charter | The boat's price for the time booked, one line per boat. Fuel ❓ and the captain ❓ are included. |
| Cleaning | The boat's cleaning fee, if it has one. |
| Add-ons | Catering, decorations and so on. Each has a guest price and what it costs KOS. Vendors are paid outside the app. Owners get no share. |
| Service fee | **One fee on every trip, however the guest pays: a flat 3.99%**, on the charter, cleaning and add-ons ❓. |
| Discount | An admin (Admin or Super admin) can add one. Operations and brokers can't, and price at the rate card or above (brokers since 2026-11-03, Operations since 2026-12-21). Discount codes: an admin makes them; anyone who may price a trip may use an existing one on it, since a code isn't a hand discount. It comes off the charter only (4.4). |
| Sales tax | None, until the accountant says otherwise ⚖️. |

- **4.1** **The price a guest is first shown leaves the service fee out** (Aidan,
  2026-12-30): a boat card, a map pin, the search filters, a boat page's "from" price and
  its lengths show the charter plus cleaning, so the numbers are round ("From $1,200",
  not "$1,247.88"). The boat page says "Plus service fee" under it. Once a time is
  picked, the fee is its own line with the total, as it is on the booking page, the trip
  page, checkout and every receipt. Until 2026-12-30 the fee was inside the first price.
  Some states and the EU require mandatory fees to be in the advertised price, which is
  why it used to be ⚖️: ask the lawyer.
- **4.2** **The fee's name.** Call it a **Service fee**, not a "credit card processing
  fee". It's charged however the guest pays, so a card-fee name would describe it
  wrongly. And a fee that looks like a card surcharge falls under the surcharge rules:
  - Visa caps surcharges at 3%, on credit cards only, never debit.
  - Connecticut bans card surcharges.
  - The EU (Greece) bans them on consumer cards.

  A service fee that's the same for every payment method avoids all of that. The lawyer
  should confirm the name and the wording ⚖️.
- **4.2a** **Never "captain and crew included".** The site says **"Captain and crew
  selection included"** (Aidan, 2026-12-30): the guest selects the captain and crew from
  a list KOS sends before boarding, and KOS doesn't assign one. The Coast Guard's rules
  turn on that wording ⚖️. It holds on the boat page, the booking page's price lines, the
  trip page, the FAQ, the experience pages and in what Idea Studio may write
  (`BRAND_FACTS`). A guest's trip page says a captain is "confirmed", not "assigned".
  Staff screens still assign captains: that is KOS's own record of who runs the boat.
- **4.3** **Gratuity isn't part of the price.** It's up to the guest, usually 10–20%,
  and they give it to the crew directly, usually by Zelle or Venmo after the trip. The
  app doesn't charge it. The trip page and the trip-details email say it isn't included.
- **4.4** **Discount codes** (2026-12-23). An offer has a code (HOLIDAY) and takes either
  1% to 50% or a dollar amount off the **charter**: every boat's charter on the trip,
  never cleaning, add-ons, tax or the service fee. The fee is then worked out on the lower
  price. A dollar amount always has a minimum charter price. KOS pays for it: the
  owner's pay and every cost stay the same, so it comes out of what KOS keeps.
- **4.5** **Who can use a code** (Eligibility on the screens): anyone (All customers), a
  guest's first booking (New customers only: they have never booked a trip, a cancelled one
  included), or guests KOS picks (Specific customers). Always once per guest, and only
  a booked trip counts (Reserved, Confirmed, Completed), so a checkout they left or a
  request nobody answered never locks them out. A bank payment still clearing counts as
  booked, and so does a trip they've paid for that isn't booked yet (its dates were taken
  first), until they get the money back. Codes don't work for a broker's client, on
  a broker's trip (assigned to one, or its source is Broker), or on a trip from
  Boatsetter, GetMyBoat or Bach.
- **4.6** **Its days and its limit.** A code starts on a day, and can have a last day to
  book by and a total limit. The limit counts every trip with the code that isn't Lost or
  Cancelled, so losing or cancelling a trip gives the use back. Two people can never both
  take the last one.
- **4.7** **When a trip's code can change:** only while it's Requested or Quoted, and
  never after money came in. A trip has one code at most, beside any discount an admin
  gives. From then on every new price works the code out again (more hours, another boat,
  another source), even after the offer expired or was deactivated. Only the KOS team can put
  one on or take it off; a broker can still price a trip that has one. Reopening a lost trip
  keeps its code; if that goes past the limit, staff see a note, not a refusal.
- **4.8** **A request with no price yet keeps its code,** and it comes off when staff
  price the trip. If the charter is then under the code's minimum price, the code still
  comes off and staff are warned.
- **4.9** **A guest is never charged a total they weren't shown.** The booking sends the
  total on screen. If ours differs, or the code stopped working, nothing is booked and the
  page shows the new price and asks them to press again. Paying a quote works the same way.
  Before a trip takes its first money online, the guest's own part of the code is asked
  again: if they used it on another trip meanwhile, or have booked one and it's for a first
  booking, it comes off and they see the new price. Its days and limit aren't asked again.
  They can have one checkout open with a code: the last one they opened. Staff can still
  record a payment by hand, and the trip page warns them. A payment that lands anyway is
  kept as it was paid, with a note on the trip.
- **4.10** **Changing an offer.** While any trip has it, its code, what it takes off, its
  minimum charter price and who it's for are fixed, and it can't be deleted. Its name, days,
  limit, specific customers and place on the website can change, and it can be deactivated
  and activated again; a trip that has the code keeps its price.
  - **An offer people were emailed is as fixed** as one on a trip: once a campaign with it
    is scheduled or sent, once anyone got the welcome email with its code (even if that
    email is off now, or has another offer), or while the welcome email is on with it.
  - While a scheduled campaign is still to go out with a code, the code can't be
    deactivated, start after that day, or get another last day: the email already has the old one
    in it. Cancel the campaign first. A schedule Resend never confirmed can't be
    cancelled, so it doesn't hold the code.
  - Once an email has gone out, the last day can change, and the form says that people's
    emails keep the old one. The campaign's own page shows the day it was sent with.
  - An offer in any campaign, a draft included, or in the welcome email, now or once sent,
    can't be deleted.

## 5. How a trip starts
There are three ways, and all three make the same kind of record: a **trip**.

| Way | Who | What happens |
|---|---|---|
| Instant Book | A signed-in guest, on an Instant Book boat | They pick a time and pay now. The time is held while they're in checkout, and it becomes a trip, already Reserved, once they've paid. An unfinished checkout leaves nothing behind. The owner is then asked, and the trip is Confirmed only once the owner's OK is in (6.3). |
| Request to book | A signed-in guest, on any other boat | They ask for a boat and a time. The owner is asked at once; their yes sends the link to pay, or staff send it sooner, or decline. |
| Staff | A broker or an admin, after a call, a text or an inquiry | Staff set up the trip, set the price and send the guest the link. The owner is asked with it. |

- **5.1** **An inquiry is a question, not a booking.** Inquiries include:
  - the website's forms: the home page, each experience page (a sandbar day, watersports, a
    sunset cruise, a special event, fishing, a term charter) and a question on a boat's page.
    An experience page's inquiry says which experience it is for
  - phone calls, Instagram, WhatsApp and email
  - marketplace leads (Boatsetter, GetMyBoat, Bach)

  Each inquiry and trip records its **source**, where the business came from, on Luke's
  list: Direct, Referral, Broker, Website, Google, Phone, Instagram, Boatsetter,
  GetMyBoat, Bach, Other. A guest who texted, emailed, wrote on WhatsApp or walked in
  came direct. No account is needed. Staff reply. If it leads to a booking, staff start a trip from
  the inquiry, and the inquiry is marked Converted, so conversion can be reported.
  Otherwise it's Closed, with a reason.
- **5.2** Each inquiry and trip is **assigned to** one person: an admin, or the guest's
  own broker, and nobody else.
  - A broker's client's new trip or lead goes to that broker, from any source: the
    broker, the website, or the team logging a call or a message. It stays KOS's when
    it comes from Boatsetter, GetMyBoat or Bach, when the website matched the guest by phone
    alone, or while the broker can't take work.
  - Admins take unassigned ones and move KOS's among themselves. A broker's trip stays
    theirs while the team records payments, confirms it and assigns the captain.
  - Moving a trip or lead to or from a broker moves its commission, so only a super
    admin does it.
- **5.3** The site promises a reply within 24 hours. Staff are alerted before that time
  runs out.
- **5.4** A booking a guest makes on Boatsetter, GetMyBoat or Bach for one of KOS's
  listings becomes a KOS trip, marked with that source, so KOS can assign a captain and pay the
  owner. The platform's payout to KOS is recorded as the payment, and the guest doesn't
  need a KOS account ❓.

## 6. Trip stages

| Stage | Means | Holds the date? |
|---|---|---|
| **Requested** | Someone asked for this boat and time, or staff saved a trip they haven't sent yet. | No |
| **Quoted** | KOS set the price and sent the guest the link to pay. | Yes, for 48 hours ❓ (staff can extend it), for as long as the guest's checkout is open, and while a bank payment is clearing |
| **Reserved** | The deposit (or the full price) is paid. | Yes |
| **Confirmed** | For every boat, the owner's OK is in (their own yes, or the team's after a call) and a captain is assigned. | Yes |
| **Completed** | The trip happened. | No (it's over) |
| **Lost** | Never paid: declined, no answer, or the date sold. | No |
| **Cancelled** | Paid, then called off. | No (the date is released) |

- **6.1** **There's no separate proposal.** A quote is simply the trip at the Quoted
  stage, and the guest's link always shows the trip as it is now. Editing a quoted trip
  changes it in place: there are no versions or options.
- **6.2** A trip isn't Reserved without money, unless an admin marks it **pay later**,
  with a reason (a corporate client paying by invoice, say).
- **6.3** **Confirming.** For each boat, the owner's OK is recorded and a captain is
  assigned. The trip is Confirmed only then: paying the deposit reserves it, and KOS
  confirms with the owner (Luke's B21, B22, B33, B36, 2026-11-10).
  - **Every booking asks the owner**, Instant Book included. Nothing is recorded on its
    own, and there is no "pre-approved" setting.
  - The owner is asked at once on a website request (even before their pay is set: the
    request leaves out "You'd earn" until it is), with the quote on a staff trip, and
    after the guest pays when they haven't answered yet (an owner whose ask is still
    running is told the guest has paid and still answers by the same link and time).
    They have a set time to answer yes or no, by the link they're sent or in the
    portal. Staff can answer for them, saying whether it came by phone or by text, with
    a note if they like.
  - **The guest may pay the deposit before the owner answers.** Only a boat whose owner
    already said no can't be paid for until staff offer another boat.
  - **A KOS fleet boat's owner isn't set up** on KOS yet, so nobody is asked by link:
    staff call them and record their OK ("Owner not set up: call them and record their
    OK").
  - **If an owner says no after the guest paid**, the trip stays booked: the team
    offers another boat, or a super admin refunds (9.1).

  If a trip isn't Confirmed 48 hours before it starts ❓, staff are alerted. The
  alert is about the owner, and it stops once the trip has started (a trip that
  already sailed is past asking).
- **6.4** Changing the boat or the time on a Confirmed trip sends it back to Reserved
  until it's reconfirmed.
- **6.5** A trip becomes Completed automatically once it ends, and never before. Staff
  can mark a **no-show**: it still counts as completed, the money is kept, and the owner
  is paid as normal.
- **6.6** A Quoted trip stays open until the guest pays, staff close it, or the date
  passes (it's then Lost automatically). Once its hold runs out, someone else can book
  the date. If that happens, the guest can't pay, and staff are told.
- **6.7** A Lost or Cancelled trip records why, from a short list:
  - **Lost:** price, went elsewhere, date not available, no answer, other
  - **Cancelled:** the guest, weather, the boat, KOS, other
- **6.8** "Booked" on the dashboard and in reports means Reserved, Confirmed and
  Completed.

## 7. Several boats or several days
- **7.1** A trip has one or more boats. Each boat on the trip has its own time (usually
  the same), guest count, captain, owner and owner pay.
- **7.2** All the boats on a trip are in one region, so a boat can't move to another one
  while it shares an open trip (3.1).
- **7.3** One boat can be on a trip for hours, a day or a week. Separate days on the
  same boat (Friday and Saturday) are two entries on one trip.
- **7.4** A trip has one payer and one price. A payment is never split across boats.
- **7.5** Staff can drop one boat from a trip. Its price lines go, and any refund is
  handled by hand (9.1). Its owner pay is handled like a cancellation (9.3).

## 8. Paying
- **8.1** **One schedule for every trip**, except Instant Book (8.2):
  - **Deposit:** 50% of the total ❓, paid to reserve.
  - **Balance:** due 7 days before the trip ❓ (today's terms say 24 hours). A trip
    booked inside that window is paid in full up front.
  - **Reminders** by email, 3 days before the due date and on the day ❓.
  - **Overdue:** staff are alerted and decide whether to remind, extend or cancel. A
    balance that a bank payment still clearing covers isn't overdue, and nobody chases it.
    The team's trip page calls it "Balance clearing", with nothing to collect, and
    recording money by hand on that trip asks first: the same money taken twice is a
    refund later (KOS-1054). Every guest email that states the balance (the receipt, the
    confirmation, the trip details, a refund, a price change) says the bank payment is
    clearing in place of asking for it (2026-12-29). When it covers only part, those
    emails and the balance reminders say what is clearing and what is to pay after it
    clears, with no Pay button, and the team can't send a pay link: nothing can be paid
    online until it lands. The Dashboard's chip says Payment clearing, To collect leaves
    a covered balance out of its total, and a search by its amount says Balance
    clearing. If that payment fails, it's owed again, unless the money came another way
    meanwhile: then the guest is told there's nothing more to pay, or is asked only for
    what's still left.
  - **One trip's deposit or due date** can be changed by admins, super admins and
    Operations (2026-12-22). Operations can't set the deposit below the usual one (the
    Settings deposit), or make the balance due after the trip's first day: that would be
    pay later without a reason (6.2). They may raise the deposit and put a raise back
    down to the usual one. Moving the date earlier, or later up to and including the
    first day, is fine, so they can still extend an overdue balance. A lower deposit or
    a later date an admin already set stays, and Operations may keep it, raise the
    deposit, or move the date earlier.
  - Moving a trip earlier, or adding an earlier boat, can't get round that. Anyone
    without pay later (Operations, and a broker changing their own trip before it's
    booked) is refused when it would leave the trip's due date, whoever set it, after
    the new first day. Only a date that was already after the old first day (an
    admin's choice) stays. Operations are told "The balance would be due after the trip
    starts. Move the due date earlier first, or ask an admin."; a broker, who can't
    change the due date, "The balance would be due after the trip starts. Ask the KOS
    team to change the due date first." Admins and super admins may.
  - **Later, optional:** charge the guest's saved card on the due date, if they agreed
    at checkout.
- **8.2** **Instant Book is paid in full when it's booked**: no deposit, so the time is
  locked in and nothing is left to collect (Aidan, 2026-11-12, as Boatsetter does). A
  request to book keeps the schedule above.
- **8.3** Ways to pay:
  - through Stripe: card, Apple Pay and Google Pay
  - recorded by staff: Zelle, cash, check or wire, with the day it arrived: a day on the
    team's calendar, never one still to come. An amount above what's left to pay on the
    trip is asked first and never refused (2026-12-29): the form may be showing old
    figures, and the same money recorded twice is a refund.
  - Affirm and Klarna: off (Aidan, 2026-12-18)
  - US bank debit: off (Aidan, 2026-12-26). It takes about four business days to clear,
    so a balance paid that way close to a trip hasn't arrived by the day of the trip.
    The one bank payment the site took was collected a second time while it cleared
    (KOS-1054). The rules about a bank payment still clearing (4.5, 6, 8.1 and 10.1)
    stay as a safety net: for the one still clearing, and in case it's ever switched
    back on. The site checks every new pay page: if Stripe offers a method that takes
    days to clear again, the team is told once a day (2026-12-29).
  - An online payment that takes a trip past its total is still recorded (real money is
    never refused), and the team's alert says to refund the extra (2026-12-29).
  - Money taken outside the site (a Stripe payment link or invoice, a QuickBooks
    invoice) reaches a trip only when staff record it there. Until then the site shows
    it as owed and still asks the guest for it.
- **8.4** The service fee is part of the price, so it's the same however the guest pays.
  There's no fee waiver for Zelle.
- **8.5** What's been paid is the payments received minus refunds. The app works it out
  each time and never keeps a second copy.
- **8.6** Every receipt says what was paid today, what's been paid in total, and what's
  left and when it's due.
- **8.7** **The guest agrees to the terms once per trip, when they first commit:** the
  request to book, Instant Book, or, on a trip staff set up, the first payment from the
  trip page. They tick "I agree to the Terms of Service and Cancellation Policy", and
  the app won't book or open checkout without it. The trip keeps when, by which login,
  which terms (the terms page's effective date) and the address and browser it came
  from. That's the proof Stripe asks for in a chargeback: an open dispute's team alert
  carries it, and the staff trip page shows "Terms accepted" with the date. A trip
  keeps the terms it was agreed under, so later payments don't ask again. Payments staff
  record (Zelle, cash) don't ask, and a question from a website form isn't a booking
  (its tick is checked but not kept).

## 9. Changes, cancellations and refunds
- **9.1** **Refunds are decided by a super admin, case by case**, for now. The boat's
  cancellation policy is a guide, not a rule the app applies. The app records every
  refund: the amount, the reason, and who decided. When a refund lowers what the trip
  costs (a goodwill refund, or a refund on a cancellation), it also goes on the trip as
  a negative line, so the guest never shows as owing it. Refunding money paid twice
  doesn't.
- **9.2** Staff cancel with a reason. Cancelling releases the date, and any open payment
  link stops working. A refund never cancels a trip by itself, not even a full one. An
  admin cancels a paid trip with nothing back; a super admin refunds it after.
- **9.3** **The owner's pay on a cancelled trip.** The owner gets the same share of
  whatever money KOS keeps as they would have had of the full price ❓. Once staff have
  decided the refund, the app suggests the owner's amount, and staff can change it.
  Until then, the owner's pay waits. (Today the owner gets nothing.)
- **9.4** **Weather:** KOS (the captain) decides. Staff reschedule, or cancel and refund.
  Trip credits come later.
- **9.5** **Reschedules:** staff change the date or time if the boat is free. It's
  recorded in the trip's history, and any price difference is billed or refunded.
- **9.6** **Changes after paying** (more hours, more guests, add-ons): staff edit the
  trip. If more is owed, the guest gets a link for the difference. If less, staff refund
  it.
- **9.7** **Goodwill refunds** after the trip come out of KOS's share. The owner keeps
  their pay unless the owner was at fault.
- **9.8** **Chargebacks:** the team is alerted, and any owner pay still waiting for
  that trip stays held until the dispute is settled. If the owner was already paid, KOS
  absorbs it ❓.

## 10. What holds a date
- **10.1** A boat can't be booked while it's busy with:
  - a Reserved or Confirmed trip
  - a quote's hold, a checkout in progress, or a bank payment that's still clearing
    (bank debits take a few days)
  - owner use, maintenance or weather (blocked by staff or the owner)
  - the owner's bookings on other platforms (from their imported calendars)
  - the boat's turnaround time after each of these
- **10.2** The database enforces this for everything KOS controls (trips, holds and
  blocks), so two trips can never overlap, even if two guests pay at the same moment.
  Bookings imported from other platforms are checked when a trip is booked. KOS can't
  stop those from happening, so a clash is flagged instead (10.4).
- **10.3** Holds end on their own.
- **10.4** If an imported calendar clashes with a KOS trip, staff are told. Nothing is
  dropped silently.
- **10.5** The calendar feed KOS shares with other platforms shows busy times only: no
  guest names, emails or phone numbers.

## 11. Owners
- **11.1** **Owner pay** is the owner's net amount for each boat on each trip. It's set
  from the boat's rates when the trip is priced, and staff can change it on a trip.
- **11.2** Owners are paid **once a super admin releases that trip's pay** (Luke's B37,
  since 2026-11-10), never before the day after the trip, by direct deposit (through
  Stripe) or by Zelle (a super admin sends it and records it, which is the release). For
  direct deposit, the owner's share is set aside in their Stripe account when the guest
  pays, and goes to their bank on the morning run after the Release, from the morning
  after the trip's local end date, in the trip's own time zone. A release stands while
  the pay is as it was: deciding owner pay again needs a new one. What's set aside in their
  Stripe account goes to their bank by a Release even if they've moved to Zelle since;
  the rest goes by Zelle.
- **11.3** Every payment to an owner is recorded. That includes the ones made before the
  app tracked payouts, recorded as "paid outside the app", so no old trip ever shows as
  owed.
- **11.4** Owners confirm every trip themselves, by the link they're sent or in the
  portal, or staff record it for them (6.3). There's no setting to skip it.
- **11.5** **The owner portal** is optional. Owners see their boats, calendar, upcoming
  trips ❓, earnings and payouts. They edit their boat details and net rates (3.4) and
  block dates. Managers an owner adds see no payouts or earnings, but can answer
  requests. The company's contact email gets every request too (2.3).
  - **What owners and managers see about a booking** (Luke's A2): date, time, guest
    count, occasion, the guest's name, email and phone, and the price KOS charged, on
    the charters they're part of (asked, answered or booked). The answer link in a
    request email works without signing in and can be forwarded, so it names the guest
    by first name only; the rest is in the owner portal.
- **11.6** Each owner gets a monthly statement. It goes out on the 1st to the 3rd, once the
  month is over in every active region. 1099s go through Stripe ⚖️.
- **11.7** An owner agreement (rates, payout timing, cancellations, insurance) comes
  later. Until then, these rules apply.
- **11.8** When a boat changes owner, its past trips stay with the old owner, and its
  upcoming trips move to the new one, with any held pay returned. Correcting a boat that
  was filed under the wrong owner moves everything. A moved trip's pay waits for a new
  Release.
- **11.9** **Where an owner is paid** (Luke's B39, since 2026-11-10). A new or changed
  Zelle or bank, an owner's first included, waits for a super admin's **Approve** before
  anything is paid to it, and that owner's payouts wait meanwhile. The super admin checks
  it with the owner first, on a number KOS already has (changed payout details are a
  common scam). Owners and admins can enter one; only a super admin approves, and Approve
  takes only what it showed: a bank Stripe can't pay out to yet waits for its own Approve.
  A change the owner makes in the portal also emails the team and every Owner on the
  account.

## 12. Captains and crew
- **12.1** Staff assign a KOS captain to every boat on a trip ❓ (big yachts with their
  own crew).
- **12.2** A captain can't be on two trips at once. Their license must be valid on the
  trip date and right for the boat ⚖️. A trip whose captain turns out to be on another
  one at that time stays Reserved, and the team is told.
- **12.3** The app records each captain's cost per trip, for KOS's revenue. Their pay
  goes through payroll. Tips that guests give the crew directly are theirs ⚖️.
- **12.4** Captains and crew see their own upcoming trips (2026-11-06): captains on
  their captain dashboard (the trips they captain or crew), crew on their Crew trips
  page, each the booked trips (Reserved, Confirmed) from now. Check-in on the day can
  come later.

## 13. Who can do what (staff)

| Action | Broker (sales) | Operations | Finance | Marketing | Admin | Super admin |
|---|---|---|---|---|---|---|
| Their own clients: add one; leads and quotes for them, priced from the rate card plus add-ons, changed until booked, sent | ✓ (a change can't leave the balance due after the trip starts, 8.1) | ✓ (every guest's) | | | ✓ | ✓ |
| Every lead, trip and guest; claim one, or assign it to someone on the team | | ✓ | see only | | ✓ | ✓ |
| Every trip's team chat | | ✓ | ✓ | | ✓ | ✓ |
| The guest's side of every trip's money: the price, what they paid, their balance (Money > To collect) | | ✓ | ✓ | | ✓ | ✓ |
| Move a trip or lead to or from a broker; move a client to another broker, or unlink them | | | | | | ✓ |
| Record a Zelle, cash or check payment, or take one back entered by mistake | | | ✓ | | ✓ | ✓ |
| The owner's yes, assign a captain or crew, confirm a trip | | ✓ | | | ✓ | ✓ |
| A discount, or a price under the rate card | | | | | ✓ | ✓ |
| Put an existing code on a trip, or take it off (4.7) | | ✓ | | | ✓ | ✓ |
| Discount codes: create one, change it, deactivate or activate it, pick its customers, delete one no trip or email has (4.10) | | | | | ✓ | ✓ |
| See the offers and how many trips used and booked with each (what they earned KOS needs KOS's margin; Marketing never see it, the guests or the trips) | | | | ✓ | ✓ | ✓ |
| Change a booked trip, mark it lost or a no-show, reopen it, "pay later", cancel it | | ✓ (not "pay later", nor cancel a paid trip) | | | ✓ | ✓ |
| Change a trip's deposit and due date (8.1) | | ✓ (not under the usual deposit, nor make the balance due after the trip's first day, by the schedule or by moving the trip, whoever set the date) | | | ✓ | ✓ |
| Add guests, captains and crew; change people's names and phones; send a guest's, captain's or crew member's login the password email | | ✓ (not a login on an owner's team) | | | ✓ | ✓ |
| Owner records | | ✓ (an owner's contact details, not its team) | | | ✓ | ✓ |
| Make someone a captain or crew, or stop them (13.10) | | ✓ (not on their own login, a staff or broker login, or one on an owner's team) | | | ✓ (any login, their own too) | ✓ (any login, their own too) |
| A boat's details and blocked dates (not what sets KOS's margin) | | ✓ | | | ✓ | ✓ |
| Delete a boat, or a catalog add-on (Settings > Add-ons; others who change add-ons switch one off with Active instead) | | | | | ✓ | ✓ |
| Who is on an owner's team: invite anyone, change a member's role, take one out, delete an owner; put a KOS team login on an owner's team | | | | | ✓ | ✓ |
| "Open as owner": an owner's portal as its Owner sees it, money included | | | ✓ | | ✓ | ✓ |
| Move a boat to another owner (sold, or "filed under the wrong owner"), from its page or the owner page | | | | | ✓ | ✓ |
| Change an owner's contact email or phone, or turn its texts on, while nobody is in its Owner role (the contact then gets the owner's pay) | | | | | ✓ | ✓ |
| Delete a guest record or a login added by mistake (nothing on it: no trips, leads, messages, unsubscribe, yes to texts or history; being on the mailing list doesn't stop it) | | | | | ✓ | ✓ (also a broker's client, and a staff or broker login) |
| Read the settings | | ✓ | ✓ | | ✓ | ✓ |
| Refunds | | | | | | ✓ |
| Enter or change an owner's Zelle (it waits for a super admin's Approve; the owner's Owners can too) | | | | | ✓ | ✓ |
| See KOS's margin: owner nets, markup, add-on costs and vendors, a captain's usual trip pay, what KOS keeps | | | ✓ (on trips and a captain's page; boat pages and Settings > Add-ons aren't theirs) | | ✓ | ✓ |
| Change what sets KOS's margin and the rate card: rates and owner nets, markup, cleaning fee, add-on prices (and "Included at no charge"), add-on costs and vendors | | | | | ✓ | ✓ |
| See how an owner is paid and their payouts; brokers' rates, Zelle and what they're owed | | | ✓ | | ✓ | ✓ |
| Money > Financials and the accountant's CSV; the KOS Agent | | | ✓ | | ✓ | ✓ |
| The Dashboard's money: performance, broker commissions, GMV by source, balances on the chips (13.12) | | | ✓ | | ✓ | ✓ |
| See the company's own income, overhead and take | | | ✓ | | | ✓ |
| Owner payouts: Release a trip's pay, Approve a new or changed Zelle or bank, record a Zelle sent | | | | | | ✓ |
| Campaigns (email broadcasts), the Mailing list (Marketing > Mailing list: who gets marketing email, adding people, downloading the list, unsubscribing someone) and the Blog. Adding someone KOS already has changes nothing about them, and unsubscribing changes only marketing email, a past guest or lead included; neither ever changes someone's text consent (2026-12-23) | | | | ✓ | ✓ | ✓ |
| Unsubscribe someone from marketing email on their own page (14.2) | | ✓ | | | ✓ | ✓ |
| Change the settings (the campaigns' mailing address too) | | | | | | ✓ |
| See who is a workspace member, at what level, invited or deactivated (Settings > Workspace members, 13.13) | | ✓ | ✓ | | ✓ | ✓ |
| Staff (Admin, Super admin, Operations, Finance, Marketing) and broker logins: access (Settings > Workspace members; Broker on the person's Access row), inviting one, withdrawing an invite, its email, the set-up or password email, deactivating | | | | | | ✓ |
| The logins of people on an owner's team: email, phone, name, the password email, deactivating | | | | | ✓ | ✓ |
| Add a broker (with their login and rate) | | | | | | ✓ |
| Deactivate or delete a broker record with no login (delete only with no commissions and no clients) | | | | | | ✓ |
| See their own commissions | ✓ | | | | ✓ | ✓ |
| Set commission rates and a broker's Zelle, record commission payments | | | | | | ✓ |

- **13.1** Every money action is logged: who, when, and what changed.
- **13.2** No two-factor sign-in, for anyone (Luke, 2026-11-02).
- **13.3** **A broker's own clients** (Aidan and Luke, 2026-11-02 and 2026-11-05). A
  broker's clients are the guests linked to them: one they add on their Clients page,
  or a new guest they make a trip or a lead for. A client stays theirs until a super
  admin moves them to another broker or unlinks them.
  - A broker sees and works only the leads and trips assigned to them (5.2): their
    clients', from the day each became theirs. A trip KOS had with the guest before
    stays KOS's. There's no shared pool to claim from.
  - Their guest search finds only their clients. An email or phone that's anyone
    else's, a login's included, is refused, "Already a KOS guest. Ask the team.", and
    nothing about that guest is shown.
  - A broker changes a client's details only while the client has no login of their
    own.
  - Clients shows each one's contact, their trips with the broker, the next or latest
    one, and whether the guest has paid. Never commission.
- **13.4** **What a broker never sees:** owners' names and contacts, KOS's margin, owner
  pay, another broker's name, rate or commission, and the team's own alerts. On their
  calendar, every trip, hold and block that isn't theirs reads "Busy", with nothing
  else. They don't pick who a trip is assigned to. Their bell, and the team emails they
  get, hold only steps on their own leads and trips that they can take themselves: an
  answer, a quote about to lapse, a late balance.
- **13.5** **A broker prices from the rate card** (2026-11-03), and so do Operations
  (2026-12-21): anyone who may not discount. A charter, cleaning or
  add-on at its listed price or above; an amount the trip already has may stay. A length
  the boat has no rate for is an admin's to price, and a trip a broker moves is priced
  from the rate for its new length. A marketplace source (Boatsetter, GetMyBoat, Bach) has
  no service fee, so only an admin logs one, unless the lead came in by it. Since
  2026-12-22 the refusals say so: "Only an admin can give a discount.", "Only an admin
  can log a marketplace trip.", "… can't go under $…: only an admin can price it lower."
  and "… has no rate for a trip this long: only an admin can price it." The check that a
  discount hasn't grown looks at hand discounts only: a code put on, changed or taken off
  never counts as one.
- **13.6** **An owner's money stays behind the money permissions** (2026-12-21, so
  Operations and Marketing, which don't hold them, can't reach it). Admins and super
  admins keep what they had.
  - "Open as owner" shows the owner's money, so it needs the money permissions, checked
    when it starts and on every page it opens.
  - Who is on an owner's team is an admin's, from the staff side: inviting anyone (as
    an Owner or a Manager), changing a member's role, taking one out, and deleting an
    owner (its team goes with it). The Owner role sees an owner's money, and a KOS team
    login joins an owner only on an admin's invite, never on an owner's own. Changing
    an owner's contact details is Operations' too (within the next rule). Each invite,
    role change, removal and such a join is on the owner's Activity.
  - While nobody is in an owner's Owner role, its contact email and phone get the
    owner's pay emails and texts. So until someone joins as Owner, changing them, or
    turning texts on, is an admin's, and so is giving a new owner a contact. Every
    change to an owner's contact is on its Activity.
  - How an owner is paid is typed only by someone who sees it: a new owner's Zelle
    from the New owner or Set owner sheet is left out for anyone else.
  - Moving a boat to another owner moves who is asked and paid for its trips, so it's an
    admin's, whatever its trips carry: a sale (its upcoming trips move), "filed under the
    wrong owner" (its past trips and their pay move too), from the boat page or the
    owner page. Operations pick a new boat's owner when they add it, and never move one
    after.
  - A new email to sign in with is how a login is taken over, so changing one needs
    that permission (admins have it). Staff and broker logins stay a super admin's to
    change; the logins of people on an owner's team need the owner's-team permission,
    which admins have. Nobody changes their own sign-in email from their Directory page,
    super admins included (2026-12-22): Account settings changes it, confirmed with a
    code, so a stolen session can't move it.
  - Deleting a guest record is an admin's (its own permission).
- **13.7** **KOS's margin stays behind the money permissions too** (2026-12-21). Admins
  and super admins see and change everything they did; Operations and Marketing get the
  rest of each page they open and none of the money, and Finance sees it without
  changing it.
  - KOS's economics (owners' nets, a boat's markup, add-on costs and vendors, a
    captain's usual trip pay, what KOS keeps) are shown only with that permission. A
    boat still says it has an owner's net, so "Can't be quoted" stays right. The
    cleaning fee and add-on prices are shown to anyone who sees the boat: guests pay them.
  - Changing what sets the margin and the rate card (the rates and owners' nets, the
    markup, the cleaning fee, add-on prices and "Included at no charge", add-on costs and
    vendors) is its own permission, so someone who may not discount can't lower the
    price they quote from either. Someone without it can still save the rest of a boat
    or an add-on, and the money they couldn't change stays as it was.
  - A captain's usual trip pay is changed only by someone who may change a trip's costs.
  - A broker's rate, Zelle, owed and paid, and how an owner is paid and their payouts,
    each need their own permission. Each part of the owner page and of Money loads on
    its own, so a missing permission leaves that part out and the rest shows.
  - A warning or flag a viewer without the money sees names the problem, never an
    amount. The owner-pay flags (no owner pay set, a decision waiting) don't reach them
    at all, on any page, and the Directory's Owners pill shows how each owner is paid only to
    those who see payouts.
  - **Timelines** (a trip's, a lead's, a person's, an owner's) for someone without the
    money permissions show only the kinds of line that have been listed as carrying no
    KOS money: the guest's price, payments, refunds and disputes stay; owner pay and
    payouts, how an owner is paid, commissions (a broker still sees their own), who
    brought a trip in, a broker's rate changes, rates, owners' nets, markup, company
    money and the team's alerts don't. A new kind of line stays hidden from them until
    someone lists it. An email to an owner reads as what it was ("Their pay was sent"),
    not its subject. An owner's own words (their yes, their no, a problem they
    reported) show with any dollar figure read as "an amount", and a no for the price
    shows without the owner's note; a trip page's owner line reads the owner's note the
    same way. Admins see every line as before, except the
    company's own income and overhead, which stay with super admins.
- **13.8** **Team alert emails carry no amounts** (2026-12-21, taken from Luke's own
  back office, KOSi; to confirm with him). For everyone, admins included. They say what
  happened and who it's about, and end with where to see the figures ("Open the trip to
  see the figures."). Who gets them is unchanged, except that an alert about an owner's
  payouts (held, pulled back, overpaid, split, released, failed, how they're paid) or an
  owner's new net rates never goes to the person a trip is given to when their role
  doesn't see that (Operations); the team alert address still gets it.
- **13.9** **The admin portal goes by permission, not by the Admin label** (2026-12-21).
  Admins, super admins, Operations, Finance and Marketing open it, each seeing only its
  own pages.
  - A trip or lead can be given to, or claimed by, the team whose role takes trips
    (admins, super admins and Operations). "Every admin" in the team's emails is that
    team.
  - Someone in the portal who opens a page that isn't part of their role sees a plain
    "Not part of your role" page with a way back to their own first page, not an error.
  - The KOS Agent reads KOS's figures, so it needs the money permissions as well as the
    portal.
- **13.10** **Operations, Finance and Marketing** (2026-12-21). Three staff roles beside
  Admin and Super admin, each holding only what its work needs (the table above).
  - One per login: never two of them, and never with Admin, Super admin or Broker.
    Only a super admin gives or takes one, and their logins are staff logins: a plain
    admin can't change their email or send them a password email.
  - **Operations** run the day's work from the rate card: every trip, lead, guest, boat
    and owner, the calendar and every trip's team chat (they write to guests there).
    They claim and are given trips.
    They see what the guest pays, has paid and owes, and never what KOS keeps, owner pay
    or nets, captain cost, add-on costs, commissions, payouts or company money. They
    don't discount, put a trip on pay later, cancel a paid trip, record or correct a
    payment, refund, change what sets the margin, move boats between owners, change who
    is on an owner's team, change any login's email or roles, delete a guest, a boat or
    a catalog add-on, change settings, or open Campaigns, the Blog or "Open as owner".
    They change a trip's deposit and due date, but never set the deposit below the usual
    one or make the balance due after the trip's first day, by the schedule or by
    moving the trip (8.1, 2026-12-22).
  - **Finance** read every trip with all its money, Money's tabs and the CSV, the
    company's own income and overhead, and the KOS Agent, and record and correct a Zelle,
    cash or check payment: they open the trip to look at it, not to change it. Nothing
    else: no trip, lead, price, boat or owner changes, no refunds, no releasing owner
    pay or paying brokers, no settings. They can read a trip's messages with its guest
    but don't write there, and reading doesn't mark them read for the team. They don't
    open boat pages or Settings > Add-ons, so they see KOS's margin on trips, not a
    boat's rates or the add-on catalog's costs.
  - **Marketing** have Campaigns, the Mailing list and the Blog, and see the Offers
    without making or changing them (their counts, never money, guests or trips), and
    nothing else. A
    Mailing list row doesn't open the person for them (person pages aren't theirs); for
    admins and super admins it does. They add contacts, export the list and unsubscribe
    someone, a past guest or lead included. Adding changes nothing about someone KOS
    already has, and unsubscribing changes only marketing email, never texts
    (2026-12-23).
  - Making someone a captain or crew, or stopping it, is for the team who add people
    and put captains and crew on trips: admins, super admins and Operations. It isn't
    Access: the role given is always captain or crew, and it's logged as a role change.
    Operations do it only on a login they may change: never their own, a staff or
    broker login, or the login of someone on an owner's team (admins and super admins
    still may on any). Operations are refused with "Only an admin can make this person
    a captain or crew, or stop it. Ask an admin."
- **13.11** **Each role sees only what it can use** (2026-12-21). The admin's top bar,
  the gear's sections, Marketing's sections, the + menu and search show each person only
  what their role opens (PORTALS 3.1, 3.3); a button that would only be refused isn't
  shown. The checks stay on the server: hiding is never the protection.
  - Campaigns, Offers, the Mailing list and the Blog are the Marketing pill's (since
    2026-12-22, Offers 2026-12-23), not Settings'. The pill shows to roles that open any of them (admins,
    super admins and Marketing) and opens the first one they open.
  - Admins, super admins, Operations and Finance start on the Dashboard; Marketing start
    on Marketing > Calendar, and have no gear (no settings section is theirs).
  - The bell shows to roles that read trips (Marketing have none), Messages to roles that
    read every trip.
  - Search finds only the kinds of record the role may read: Finance find no boats,
    Marketing find no records.
  - Finance start nothing: no New trip or lead, New boat, New owner or New person, and a
    lead's Build the trip is the KOS team's.
  - Adding an owner offers their Zelle only to roles that see how owners are paid, and
    their email, phone and the invite only to admins and super admins. Changing a boat's
    owner (sold, or "Filed under the wrong owner") is offered only to admins and super
    admins.

- **13.12** **Who sees the Dashboard's money** (2026-12-21). One Dashboard for everyone
  who works every trip (PORTALS 9.1).
  - Admins, super admins and Finance see its money: performance, broker commissions,
    where bookings come from by GMV, and the balance on each upcoming trip's chip. Super
    admins and Finance also see the company take. (Cash position and owner payouts came
    off the Dashboard 2026-12-27; they are on Money > Financials.)
  - Operations see the day's work with no amounts: the upcoming trips (their money chips
    say Paid, Payment clearing, Balance due, Balance overdue or Not calculated yet), a count of trips by
    month, and where bookings come from by count. No amount reaches their page.
  - Marketing go straight to Marketing > Calendar.
  - **Hide money** lets someone who sees the money take it off the Dashboard before
    sharing their screen; they then see exactly what Operations see. It is a display
    preference held by that browser, not a permission: it never lets anyone see more, and
    it covers the Dashboard only (a trip page opened while sharing still shows amounts).
- **13.13** **KOS's own staff are Settings > Workspace members** (2026-12-21, called
  Settings > Team until 2026-12-22; PORTALS 3.5). Every login that opens the admin is a
  workspace member, at one level: Super admin, Admin, Operations, Finance or Marketing.
  - Admins, super admins, Operations and Finance can see the list; only a super admin
    invites, changes a level, resends or withdraws an invite, deactivates or reactivates.
  - A login is a workspace member or a broker, not both: a broker is refused a level until
    Broker is turned off on their Directory page, and Broker can't be turned on for a
    workspace member, or for a deactivated login. An older login that is both can be given a level,
    which turns Broker off.
  - Inviting an email that already has a KOS account asks first, then gives that account
    the level; only someone who has never signed in is emailed. If the invite email fails,
    the invite stands and Resend invite sends it again.
  - Withdrawing an invite deletes the login, so only an invite that is nothing else can
    be withdrawn: never signed in, no other role, no guest record, no owner team, no
    history, checked again as the login is deleted. Anyone else loses their access with
    No admin access and keeps their account.
  - A super admin can't take away their own super admin, so one is always left.
  - Settings > Workspace members is the only way to become one. Add person gives no
    access level: a captain or crew member it adds has a login with no role until their
    profile is saved, and a level sent with it is ignored (2026-12-22).
  - What each level can and can't do is said in two short lists, Can and Can't, under
    its badge (2026-12-22). The Access levels panel lists the levels most access first
    (Super admin, Admin, Operations, Finance, Marketing); the cards a super admin picks
    from put Super admin last, so the level that gives everything isn't the first pick.
    The lists only describe the table above: each line is checked against
    the permissions by a test, so a line that stops being true fails the checks until
    its words are fixed. Changing the lists never changes anyone's access.
- **13.14** **Every super admin hears about every access change** (2026-12-22), so a
  change made from a stolen session is seen by the other founder.
  - Any change to a staff or broker login emails every super admin who can sign in, the
    one who made it too: an invite, a level or Broker given, changed or taken away (Add
    person > Broker too), an invite withdrawn, the sign-in email changed, deactivated,
    reactivated or deleted (on its own, or with its guest record from the guest's page).
    Who gets it is read from the logins, never the team alert address.
  - The email has no amounts. Its subject starts "Access change: ". It says who did it
    and to whom (each with their email), the access before and after ("Admin →
    Operations"), when (on the team's clock), and links to Settings > Workspace members.
  - When the sign-in email changed, the old address gets its own short email ("Your KOS
    Yachts sign-in email was changed"): the new address, who changed it and when, and to
    call KOS Yachts. It has no admin link, and says "KOS Yachts" at the top, not "KOS
    admin", as it may reach a broker. Only an old address that was confirmed gets it:
    one never proven theirs (a typo fixed after an invite) may be a stranger's.
  - Only super admins who can sign in get the founders' email. A super admin who stops
    being one because of this change (their level changed, or deactivated) isn't emailed.
  - Nothing is sent for a guest, captain or crew login, a save that changed nothing, or
    a refused change. The email goes once the change is saved, and a failed email never
    undoes or fails the change.
  - Not yet: changing your own email in Account settings sends no email. Terminal
    scripts run with database access (database/scripts/set-super-admin.ts, and
    pre-drop-fix.ts's deactivate) change access without an email either: whoever runs
    them tells the other founder.

## 14. Messages

| To the guest | When | Today |
|---|---|---|
| We got your question or request | Right away | ✓ |
| Your trip, with the link to pay | When staff send it | ✓ (the proposal email) |
| Payment received, with the receipt (the first one says we're confirming the date with the boat) | Each payment | ✓ |
| Your trip is confirmed | Once the owner's OK and the captain are in (6.3) | ✓ |
| Balance reminder, then balance due | 3 days before the due date, and on the day ❓ | New |
| Trip details: where, when, boarding details and parking (3.8), what to bring, and that gratuity isn't included | 48 hours before | New (the FAQ promises it) |
| Thank you, and a review request | The day after | New |
| Cancellation; refund | When it happens | New |
| Welcome, with an offer's code if the team picked one (14.6) | An hour after they sign up, while it's on | Built 2026-12-23 |

- **14.1** Texts go only to guests who agreed to texts, and replying STOP stops them ⚖️.
  - Staff can't send a quote or a balance link by text to a guest who hasn't agreed, or
    who replied STOP: the app refuses and says so ("Maya hasn't agreed to texts, so a text
    won't reach them. Send it by email instead."), and nothing on the trip changes.
  - A guest agrees themselves, by ticking the texts box on a booking or inquiry form. A
    guest that staff type in starts without it. There is no way yet for staff to record
    a guest's OK ❓.
  - Offers by text need their own yes (14.9). Neither this agreement nor marketing email
    stands in for it, nor the other way round.
  - Someone who texts KOS first has agreed to be answered by text. Staff changing a
    guest's phone takes the agreement back: it was given for the old number.
  - Asking to stop in one's own words ("please stop texting me") counts as STOP too ⚖️.
  - **A guest's text reaches the team (2026-12-24).** One from a guest with an open trip
    lands in that trip's Messages, and the team's answer there goes back as a text. One
    from someone with an open lead lands on the lead, an owner's on their account, and
    anyone else's becomes a new lead. The team gets an email each time, and the bell
    shows it. Pictures stay in Twilio; the message says how many there are.
- **14.2** Marketing email is on for everyone who gives KOS their email, until they
  unsubscribe (Aidan, 2026-12-23). One plain line says so wherever someone gives it, and
  every email has an unsubscribe link ⚖️. Nobody needs a yes on record, and the old list
  goes in as people who already said yes. Texts are separate (14.1).
  - **Who doesn't get it:**
    - anyone who unsubscribed
    - a broker's own client (13.3)
    - someone whose login is deactivated
    - an address a booking site made up (Boatsetter, GetMyBoat, Airbnb and the like): it
      isn't the person's own
    - people who work with KOS: staff, captains, crew, owners and brokers, unless they
      switched News and offers on themselves in their profile
  - **What counts as unsubscribing:**
    - the Unsubscribe link in the email. The welcome email's opens a KOS page with one
      button and no sign-in (opening it changes nothing, since mail filters open links),
      and the Unsubscribe button that Gmail and other mail apps show works too. If their
      guest record was deleted since, the link counts for whoever has that address now
    - turning News and offers off in their profile
    - being unsubscribed or deleted in Resend
    - marking an email from KOS as spam
    - the team's Unsubscribe, on the Mailing list or on the person's page
    - being in a file the team imports as Unsubscribed
    - a campaign email that bounces for good (recorded as "resend:bounced"). A booking
      email that bounces, or a bounce that isn't known to be for good (a full inbox,
      say), doesn't count.
  - **Only the person's own act lifts one:** switching News and offers back on in their
    profile, signed in. The team can't undo it, and neither does a list they're on, a
    booking or question they send later, or joining on the news page: anyone can type an
    address there.
  - **List only.** Someone KOS has only as an address on the mailing list (from a list,
    the news page or added by hand, with no login, trip or lead) gets marketing email
    like anyone, but isn't a guest yet: the Directory doesn't list or count them. The
    moment they sign up, ask or book, they're a guest, on the same record.
- **14.3** Analytics load only after the visitor accepts cookies ⚖️.
- **14.4** Every message sent is logged on the trip.
- **14.5** The team is alerted about:
  - new inquiries and requests, and a broker's new trip or lead (never the broker who
    made it)
  - payments
  - trips not confirmed 48 hours before
  - overdue balances
  - calendar clashes
  - payout problems
  - a text from a guest, an owner or anyone else (14.1)
  - every change to a staff or broker login's access: to the super admins only (13.14)
- **14.6** The welcome email is one marketing email to each new account, and the team turns
  it on or off (2026-12-23). It's off until someone turns it on.
  - **Who gets it:** someone who made their own account after it was turned on and
    confirmed their email, unless 14.2 leaves them out or they already have a trip, one
    still at checkout included. An account staff made for someone doesn't get it.
  - **When:** an hour after they sign up, so nobody gets it in the middle of booking, and
    never more than 3 days after. Once per person, ever.
  - **The offer** is optional: one open to everyone, or for a first booking. On a day its
    code wouldn't work, the email goes without it.
  - **Its words are the team's** (2026-12-24): subject line, preview text, headline, body,
    image and button. Until someone changes them it goes out with KOS's own, and Restore
    default brings those back. A change counts from the next email. It can't be saved with
    no subject line, nothing written, or a button with no link. With no button of its own
    it opens the offer, or the boats.
  - It needs the company's mailing address, as a campaign does ⚖️. Turning it off and on
    again starts from that moment: nobody who signed up in between gets it.
  - Marketing sees how many people got it and how many of them booked with its offer, and
    who turned it on or off, or changed its offer or its words, is on record. Neither change
    ever turns it on or off.
- **14.7** Campaigns (2026-12-23).
  - **A code in the email.** A campaign can carry one offer, open to everyone or for a first
    booking. The email shows the code, what it gives and the last day to book. It can't go
    out on a day the code wouldn't work: expired, deactivated, at its limit or not started.
  - **What goes out is what was reviewed.** If someone changed the campaign since the
    person pressing Send opened it, nothing goes, and they're asked to reload the page.
  - **Something to press.** An email needs an offer, a button, or a link, an email address
    or a phone number in its words before it can go.
  - **A planned day** is a note on the calendar. It sends nothing.
  - **Results** are what the email service counted, in people. Opens are a rough guide,
    since some mail apps open every email by themselves. Up to 4% bounced and 0.08% marked
    as spam is normal; fewer than 3 spam reports never read as high.
  - **Booked with a code** counts the Reserved, Confirmed and Completed trips with it,
    however the guest came by it, so two campaigns with one code show the same trips.
    Marketing see the count, never the money.
- **14.8** Social posts (2026-12-23).
  - The team plans what goes on Instagram, Facebook, TikTok and YouTube, on the same
    calendar as the campaigns. A post has a day and one or more channels, and can belong to
    a campaign, which can have posts over several days.
  - **KOS publishes only through Buffer, and only when a person presses the button** (since
    2026-12-24): a photo post, to the accounts KOS connected there, at the post's own day and
    time, once for each account. Until Buffer is connected, and for reels, carousels and
    anything else, somebody posts it on the network, then marks it published. One whose day
    has passed unmarked reads Overdue.
  - While Buffer has a post, or may have it, nobody can change, move or delete it in KOS, or
    mark it published, so it never goes out twice. It reads Scheduled, Needs approval or Check
    Buffer instead of Planned. It's free again once it's published, refused or deleted there,
    and a day after its time at the latest.
  - A new time set in Buffer moves the post on the calendar, to its earliest channel's.
  - Deleting a draft campaign leaves its posts on the calendar.
- **14.9** Offers by text (2026-12-24) ⚖️.
  - **Who gets them:** only someone who said yes in the offers box itself: on the home
    page's form, the term charters form, or in their profile. The box starts empty, says
    what they agree to, and isn't needed to send the form. KOS keeps when, where, the
    number and the exact words. Staff can turn it off for someone, never on, and no list
    or file can add anyone.
  - **Who doesn't, whatever they ticked:** a number that texted STOP, on anyone's record;
    someone whose number changed since; a broker's own client; a deactivated login; and
    numbers outside the US states, or in Hawaii.
  - **The first text** says they're signed up and how to stop. Each phone gets it once.
  - **A campaign's text** goes with its email: its own words, the campaign's offer with its
    link, KOS Yachts' name first and "Reply STOP to opt out" last. Two messages long at
    most, links only to kosyachts.com, and no word about alcohol: carriers block it.
  - **When:** from noon to 8 PM in Miami, on Sundays from 2 PM, which is daytime from New
    York to Alaska. It starts once the email has gone. An email after 7 PM is followed the
    next day. Whoever wasn't reached by 8 PM that day gets none.
  - Each phone gets a campaign once, and a text never goes without the campaign's email.
  - **Cancel SMS** stops the ones that haven't gone. The code can't be turned off while
    they're still going out.
  - A copy of a campaign starts without its text.
  - STOP ends both kinds. START brings back trip texts only: offers need the box again.
  - The words of the boxes and what a text may say are what the carriers approved. Change
    them only with a new registration.
  - KOS gives nobody a mobile number, or that someone agreed to texts, for marketing. The
    privacy page promises it (section 3), and the carriers refuse a registration without it.
- **14.10** Idea Studio (2026-12-24).
  - It writes ideas for posts and emails from what KOS has: the boats and their prices, the
    offers that are on, the brand voice, the dates coming up, and what's planned already. It's
    given no customer, trip or money that isn't public.
  - **An idea is only words.** Nothing is planned, sent or published until someone makes a
    post or a draft campaign from it, and those go by rules 14.7 to 14.9. A text it suggests
    is never put in a campaign by itself: Add SMS does that.
  - Unless it's asked about one boat, it picks from the boats in season: the ones whose
    region goes out in those months (Settings > Regions, 1.5).
  - It says a price only as the boat page does, with its hours, and a code only while that
    offer is on. It never calls a price all-in and says nothing about gratuity.
  - The person who publishes it checks it: it can be wrong.
  - Each person has 30 requests a day and the team 100. The KOS Agent has 60 and 200.
- **14.11** **Settings > Automated emails** lists the emails the app sends guests, owners and
  captains by itself (sign-in codes aside), and when each goes. Anyone who can read the
  settings can open one, filled in with made-up details, and send a test of it. Changing
  their words takes a code change; the welcome email's are the team's to change (14.6).

## 15. Reports
- **15.1** Reports are per region, in that region's local time. The day money came in or
  went out is a day on the team's clock, wherever the trip was. A region that's off still
  shows in a report when trips sail there in the period.
- **15.2** **KOS revenue** on a trip is what the guest pays, minus:
  - any tax (it's passed on)
  - owner pay and captain cost
  - add-on costs and other costs (fuel, dockage)

  KOS revenue is then split between any broker commission (2.6) and what KOS keeps.
  Stripe's fees are recorded on each payment and come out of what KOS keeps.
- **15.3** Money KOS keeps from a cancelled trip counts as revenue.
- **15.4** When revenue counts (booked, paid or sailed) is the accountant's call ⚖️.
  Today it's the month the trip sails.
- **15.5** A monthly export for QuickBooks: payments, refunds, owner payouts and fees.

## 16. Still open
Nothing here blocks the data model, and each item has a default.

**For Luke**

| # | Question | Default |
|---|---|---|
| 1 | The deposit | 50% of the total |
| 2 | When the balance is due | 7 days before the trip (today's terms say 24 hours) |
| 3 | How long a quote holds the date | 48 hours |
| 4 | What the 3.99% service fee is charged on | The charter, cleaning and add-ons, after any discount |
| 5 | Fuel | Included in the price |
| 6 | The captain | Included in the charter price, not a separate line |
| 7 | Owner pay when a trip is cancelled | Their share of whatever KOS keeps |
| 8 | Discounts | The KOS team only; brokers price at the rate card or above (decided 2026-11-03). Discount codes: 4.4 to 4.10 (2026-12-23) |
| 9 | Greece | Sold in euros? Are Greek owners paid in euros? |
| 10 | Big yachts and charter companies with their own crew | Does a KOS captain still go? |
| 11 | Bookings made on Boatsetter or GetMyBoat | Entered as a KOS trip, paid by the platform |
| 12 | What owners see about a trip | Superseded by A2 (2026-11-09): date, time, boat, guest count, occasion, the guest's name, email and phone, and the price KOS charged. Managers too. The answer link shows the first name only (11.5). |
| 13 | Affirm and Klarna | Off (Aidan, 2026-12-18). They cost KOS about 6%, and the service fee stays the same. |
| 14 | A chargeback after the owner was paid | KOS absorbs it |
| 15 | Reminder and alert timing | Balance reminders 3 days before the due date and on the day; "not confirmed" alert 48 hours before the trip |
| 16 | Broker commissions: who earns one on a trip | Only a broker who brings their own client, on that client's trips (decided by Luke, 2026-11-02) |
| 17 | Broker commissions: how much, and when they're paid | A % of the trip price (about 10%), set per broker (Luke's B42, 2026-11-10; before that a % of KOS's revenue, which older commissions keep); paid after the trip; by Zelle today (direct deposit for brokers: wanted?) |
| 18 | Boats listed outside KOS's regions (August's data had boats in Nassau, Santo Domingo and Singapore, and some with no time zone) | Hidden from the site until each is given a region. The Hamptons, the Bahamas and the Dominican Republic are regions, added switched off: which does KOS sell? Singapore isn't one. |
| 19 | Rounding guest prices worked out from the margin | Up to the nearest $5, as owner-listed boats do today |
| 20 | Broker commission on a cancelled trip (2.6) | The broker's frozen rate on what KOS kept after refunds (less tax), payable the day after the cancel |

**For the accountant**
- Taxes on charters in each region: sales tax in Florida, Illinois and Connecticut
  (plus any local tax), and VAT in Greece. Do they apply to the service fee too? The same
  for the Hamptons (New York), the Bahamas and the Dominican Republic if KOS sells there.
- Tips guests give captains directly (Zelle, Venmo): what captains have to report for
  payroll.
- When revenue counts, and what the QuickBooks export needs.
- 1099s: Stripe can file them for owners paid by direct deposit. Owners paid by Zelle
  need their tax details (a W-9), which the app doesn't collect yet.

**For the lawyer**
- The service fee: its name and wording, and showing the full price up front (4.1, 4.2).
- Passengers for hire: captain licenses and passenger limits by boat (3.5, 12.2).
- Texting consent and STOP handling (14.1), and marketing email being on by default, with
  one line saying so and an unsubscribe link in every email (14.2).
- Privacy and cookies (14.3).
- The public terms, cancellation and privacy pages must match these rules (see Part 3 of
  `BUSINESS-MODEL.md`).

## 17. What this changes in the app
These are the big changes; the gap analysis will cover the rest.
- An inquiry is no longer a booking. A trip starts as Requested, Quoted or Reserved.
- No proposals: one trip, one link, in the guest's account.
- A multi-boat trip is one trip with several boats, not a "party" of separate bookings.
- Every boat uses net rate + margin. Owner pay is a real amount on each boat of a trip,
  not an expense line.
- One service fee on every trip, a flat 3.99% (no $0.99, no card-fee waiver). No
  gratuity in the price.
- Broker commissions come back, as a share of the trip price (B42; first planned as a share
  of KOS's revenue).
- Owner pay goes out only when a super admin releases it, to payout details a super admin
  approved (B37, B39).
- One payment schedule (deposit %, due date, reminders) for every trip a guest requests
  or staff set up. Instant Book is paid in full (8.2).
- Everything that holds a date goes through one calendar that the database guards.
- An account to book, and a customer record for everyone.
- Every boat has its real owner on record. KOS's own record keeps only its 2 boats.
- Past owner payouts are recorded as history, instead of a cutoff date in the code.
