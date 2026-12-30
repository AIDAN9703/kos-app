# Trying the new KOS app

A walk-through for Aidan and Luke, to try the redesign and write down what to change.
It runs on its own copy: branch `dev` (the folder `~/kos-app`) and its own
test database. Nothing here touches real guests or real owners.

- **Email** goes to Resend's test inbox, never to the person. The dev server also
  prints each email's text in its terminal, links included.
- **Texts** are off. The terminal prints what would have been sent.
- **Payments** are in Stripe test mode. Use the card 4242 4242 4242 4242, any future
  date and any CVC.
- **Uploads** (photos, an insurance policy) go to the same ImageKit account as the live
  site's, in a `/dev` folder of their own. Upload only test files.
- **The trial data is small:** a few test trips, a little over 200 boats, nearly all
  under KOS fleet, two owners with a boat of their own, and 3 broker records (the
  counts are in `docs/APP-STATE.md` section 13). Only the test broker can have clients
  and earn: one is an old team record, and one has no login (kept to try its ⋯,
  section 6 step 19, until it's deleted).
  A clean-up of the old test people and boats is decided but not run yet
  (`docs/APP-STATE.md` section 13); the logins this guide uses stay.

---

## 1. Run it and sign in

1. In Terminal: `cd ~/kos-app`, then `npm run dev`. Wait for "Ready".
2. Open `http://localhost:3000/sign-in`. **Luke: choose Password and sign in with your
   password, not a code.** Your login, two other admins' and the test broker's have a
   password and an email that isn't confirmed yet, and a code on one of those deletes
   its password (section 6, "Before you start"). Anyone else: type your email.
3. **The code doesn't reach your inbox.** Look in the terminal running `npm run dev`
   for a line like `[auth] sign-in code for you@example.com: 123456`, and type that
   code in. On `dev.kosyachts.com` there is no terminal and the code goes to the test
   inbox, so sign in there with a password.
4. Each email address gets 3 codes in 10 minutes. After that, wait. A code to confirm an
   email (after a password sign-up, or profile's Verify) prints as
   `[auth] email confirmation code for …`. Changing your email in the profile (the
   pencil on Email) prints `[auth] email change approval code for …` (to your current
   address, when it's confirmed) and then `[auth] new email code for …`.
5. Signing in takes you to the admin (`http://localhost:3000/admin`). Section 6 tries
   where everyone else lands.

## 2. The owner portal and the broker portal

**As an owner (read-only).** Directory → Owners → open the owner with a boat (not KOS
fleet) → **Open as owner**. You see their portal as the owner sees it, in the site's
light look, for 2 hours. A banner
says Read-only, and every save is refused. **Back to admin** in the banner brings you
back.

**As a broker.** A broker quotes for their own clients only (BUSINESS-RULES 13), and
every new broker login is an outside broker. Sign in as the test broker
(`testbroker@gmail.com`) with its password if you have it. A code works too (it's in
the terminal), but its email isn't confirmed yet, so signing in by code confirms it and
deletes its password (section 6). Or make one:
1. **+ → New person** → **Broker**, using a second email of yours, with Commission %
   `10` (it's required). The terminal prints their set-up email, "You've been added to
   KOS Yachts as a broker."
2. Their page opens, with the **Broker** panel: their rate, their Zelle, what they're
   owed and their clients. A super admin changes the rate and the Zelle there.
3. Open a private window and sign in with that email (the code is in the terminal
   again). You land on the broker portal, `http://localhost:3000/brokers`.

A new broker starts with no clients and an empty list. Their clients are the guests
they add, and every new trip or lead for one of them comes to them, whoever makes it.
Section 5 walks through it.

---

## 3. The admin

**The top bar.** Seven pills (Marketing is the last), then search, +, the bell, Messages
(the speech bubble; section 7), the gear and your account.
Someone with more than one portal (admin and owner, say) gets a small arrow on the
name next to the logo: it switches between their portals. The account menu has Your
profile and the same switches.

**Editing.** Every record edits in place, a row at a time: the pencil beside a value
opens just that row, with Save and Cancel. On a trip, the pencil on Guest pays opens
the price editor. There's no page-wide Edit mode any more.

| Page | Worth trying |
|---|---|
| **Dashboard** | <ul><li>The header row: Month, Year and All time, the arrows, and a region when there's more than one to pick from. Performance, where bookings come from and broker commissions follow it; Upcoming trips always starts today.</li><li>Performance across the top: pick GMV, Expenses, Revenue or Trips for the chart, with Guest payments beside it.</li><li>Upcoming trips: the four tiles (Next 30 days, Next 7 days, Not ready, Balance overdue) switch the list; a boat's tile opens its trip.</li><li>Where bookings come from and broker commissions for the period, beside Upcoming trips.</li></ul> |
| **Trips** | <ul><li>The lanes and the Next column. Open the Reserved trip: its money card, the owner line, and the timeline, where automatic steps carry an Auto chip.</li><li>A broker's trip has a small Broker tag in Assigned (section 5 makes one).</li><li>Cancel and refund on a test trip with a Zelle part you don't tick as sent. It waits in Money > To pay.</li></ul> |
| **Calendar** | <ul><li>Boats × days, with region, size and owner filters.</li><li>Find a free boat for a date, a start and a length.</li><li>Drag across a row to block dates.</li></ul> |
| **Boats** | <ul><li>The list's filters (Live, region or No region, owner, No rate). Tick a few boats and press Set region to give them all one, or Put live to put the hidden ones on the site.</li><li>A boat page: the calendar, rates with Fill nets, booking rules, To go live.</li><li>Change the owner with the Set owner sheet, and upload an insurance policy.</li></ul> |
| **Directory** (People until 2026-12-21; old links still work) | <ul><li>The pills: Everyone, Guests, Owners, Crew, Brokers (KOS's own staff are Settings > Workspace members, the mailing list Marketing > Mailing list). The filter Marketing email OK is who gets offers and news by email. Someone who is only on the mailing list isn't listed here until they sign up, ask or book. Everyone is people only; Owners lists the owner businesses, with a People column naming each team, and its + is New owner. Brokers lists the outside brokers who sign in.</li><li>A person's page: the role chips beside the name, the copyable email and phone, Login details' Access row, and the Activity panel on the right with its Trips pill.</li><li>Your own page: your email has no pencil, and a line under it says "Change your own email in Account settings, with a code."</li><li>A broker's page: the Broker panel (rate, Zelle, owed, paid this year, clients) and a Clients tab on the right (section 6, step 15).</li><li>A guest's Broker row: "KOS", or "Client of …", with Move and Unlink in its ⋯ for a super admin (section 5).</li><li>The ⋯ on a person: Stop being a captain or crew, Deactivate and Delete, in red; Delete shows only for someone with nothing on them (section 6, steps 16 to 20).</li><li>The owner face: Money, the payout rows, Mark sent, Open as owner, and the Team names that open each person.</li></ul> |
| **Money** | <ul><li>To collect: Send link and Copy pay link.</li><li>To pay: Send by Zelle, To release (Release), Released, Waiting on a decision (Use $X), Problems; the pill's total counts To release, and trips not over yet aren't listed.</li><li>Commissions: one panel per broker, and Broker rates on the right, read-only: each name opens the broker's page, where the rate is set (change the test broker's rate there, then look at their Activity). The payroll month holds only the team's older commissions.</li><li>Financials (section 8).</li></ul> |
| **Marketing** (in Settings until 2026-12-22) | <ul><li>A rail down the left like the gear's: Calendar, Idea Studio, Campaigns, Offers, Mailing list and Blog. The pill opens on Calendar.</li><li>Idea Studio (2026-12-24): pick Social posts or Email campaigns, add a brief, a theme, a boat, an offer or a key date, and press Generate ideas. Add to calendar makes a post, Create campaign a draft; nothing is sent or published. Save shares an idea with the team, Revise changes it, and Brand voice says how it should sound. The ideas are written by AI, so check prices, dates and names.</li><li>Texts with campaigns (2026-12-24): Add SMS in a draft. Here nothing is ever texted.</li><li>Calendar: campaigns, social posts and offers by day. Press a day to start a campaign or a post for it. A post is a plan: somebody posts it on Instagram, Facebook, TikTok or YouTube by hand, then marks it published here.</li><li>Offers (2026-12-23): create a promo code, copy its link and book with it (FLOW-TEST-PLAN A5).</li><li>Campaigns: New campaign by the title starts from a template (Holiday offer, New boat, Blank email) or a past campaign. A draft has Details, Content, Schedule and Social posts, and Review and send at the bottom goes to the first thing missing until it's ready. One that was sent shows how many were delivered, the open and click rates, and the bookings with its code. The welcome email for new sign-ups is under the list, off until someone turns it on. Here campaigns go only to `@resend.dev` test addresses.</li><li>Mailing list: everyone who gets marketing email, which is on for everyone who gives KOS their email until they unsubscribe. All, Subscribed and Unsubscribed, and a list picker beside them. Add contacts by the title takes a single contact or a file: use made-up `@example.test` addresses, and read the Import summary before you press the button. The ⋯ at the end of the toolbar has Export contacts and Sync unsubscribes. A row opens the person. An old People mailing list link comes here.</li><li>Blog: the posts, with New post by the title. A Scheduled post needs a publish date; the job that publishes it runs only on the live site.</li></ul> |

**The gear (Settings).** A rail down the left: Business rules, Workspace members, Add-ons,
Regions, Automations and Automated emails. Each page is titled with its section, and its
New … button sits by the title. On a phone the sections are one row of pills above the
page, as in Marketing.
- Workspace members (Team until 2026-12-22; search still finds it by "team"): Members,
  everyone who opens the admin with their level, Invited for anyone who hasn't signed in
  yet, and Deactivated at the bottom; Access levels on the right shows each level's
  colored badge with what it Can and Can't do in two short lists (the Invite and Manage
  cards show the same). Invite member, Manage, Resend invite and Withdraw are a super
  admin's (step 6).
- Regions: New region by the title adds one (its name, time zone and season), and a
  row's pencil edits it; both are a super admin's. A region with live boats stays on, and
  its row says why. A region that's off refuses new trips, leads and boats.
- Automations lists each job's last run. Here the line at the top ends "Nothing runs on
  a schedule here: the schedule runs the jobs in production only.", and no job shows a
  next run, because the automatic jobs run only on the live site.
- Automated emails lists what guests, owners and captains get by themselves. Open one to
  read it, filled with sample details, and press Send test email: here it goes only to the
  team alert inbox or a `@resend.dev` test address.

**+** has New trip or lead, New boat, New owner and New person. New owner still opens
the old sheet (section 9).

**Search** (Cmd+K). Try a trip number, a guest's name, a boat, or an amount like
`$1,250`. Its last row, Ask KOS, opens the KOS Agent with your question typed in.

**The bell** is Needs you: Now, Today and This week, with Mine or Everyone. Its badge
counts Now and Today, red when something is in Now.

---

## 4. The owner portal (Open as owner)

| Page | Worth trying |
|---|---|
| **Overview** | <ul><li>Waiting on you, Coming up and Needs attention.</li><li>The 4-week outlook.</li></ul> |
| **My boats** | <ul><li>A boat's Calendar. A trip waiting on the owner's answer shows as "Owner asked".</li><li>Rates (no "Ask me before each booking" any more: every booking asks the owner).</li><li>Listing, with the insurance policy.</li></ul> |
| **Charters** | <ul><li>Requests, Upcoming, Past and Cancelled.</li><li>A charter page, and Tell KOS (refused here, since the view is read-only).</li></ul> |
| **Earnings** | <ul><li>Next payout, by month and by boat.</li><li>Download a monthly statement.</li></ul> |

**The owner's answer link.** That owner's boat asks before each booking. Make a New trip
on it and press **Ask {owner} and send**. The terminal prints the owner's email with its
`/o/…` link. Open it to answer yes or no, as the owner would. Their answer shows on the
trip page.

---

## 5. The broker portal

Sign in as the test broker in a private window (section 2). Their bar has four pills:
Trips, Clients, Calendar and Earnings. They start with no clients and no trips.

**Walk through it.** Keep two windows side by side: yours (a super admin) and the
private one, signed in as the test broker.

1. **Give the broker a rate.** Yours: **Directory** → **Brokers** → "testbroker broker" →
   the **Broker** panel's **Rate** pencil → Commission % `10` → **Save**. In **Money** →
   **Commissions**, **Broker rates** (on the right; on a phone, below the panels) now
   reads "10% · Paid by Zelle". With no rate a broker earns nothing.
2. **Add a client.** The broker's: **Clients** → the gold **+** → Name `Trial Client`,
   Email a spare address of yours (like `you+client@gmail.com`), Phone empty → **Add**.
   It says "Client added.", and their row lights up, with no trips yet.
   - Add the same email again: "Already your client.", and nothing new.
   - Add one with the email you sign in with: "Already a KOS guest. Ask the team.", and
     nothing is made.
3. **The broker quotes their client.** The broker's: **Trips** → the round **+** → in
   the guest box type `Trial` and pick Trial Client → a date, a start, a length and
   guests → a boat that shows a price → **Send the quote**. The trip is theirs, and
   Clients now shows 1 trip, this one, Unpaid.
   - The team's email about it ("KOS-…: a new trip from testbroker broker") goes only to
     `ADMIN_ALERT_EMAIL`, which isn't set here, so the terminal running `npm run dev`
     prints `[alert] Nobody to alert (…): KOS-…: a new trip from testbroker broker`
     instead.
4. **The team sees it as the broker's.** Yours: **Trips** → the new trip's Assigned reads
   "testbroker broker" with a small Broker tag. Open it: the money card's Where it goes
   has "Broker commission · testbroker broker", at "10% of the trip price · owed once
   booked" (a share of the price before tax, since 2026-11-10).
5. **Record the deposit.** Yours, on that trip: **Record payment** → Method Zelle (already
   picked) → under Amount, tap "The deposit, $…" → **Record payment**. The trip is
   Reserved and still the broker's, and their commission is written at 10%. The
   broker's: **Earnings** lists it as an Estimate, and the row opens the trip;
   **Clients** shows Deposit.
6. **An admin logs a phone trip for the client.** Yours: **+** → **New trip or lead** →
   type `Trial` in the guest box: the result reads "Client of testbroker broker"; pick
   it → Source **Phone** → Assigned to reads "testbroker broker (their broker)" → a
   date and a boat → **Save draft**. It's the broker's: it shows in their Trips. The
   price panel adds "Broker commission · testbroker broker · 10%".
   - As a super admin you can pick yourself in Assigned to instead. For a plain admin
     the field is read only: "Only a super admin can move a broker's trip."
   - Pick Boatsetter, GetMyBoat or Bach as the source and Assigned to reads "Me": marketplace
     trips stay KOS's.
7. **A website lead from the client.** In any window, open the home page and scroll to
   its last section, "Ready for your next adventure?" (the contact page and its form are
   gone since 2026-11-12) → Full name `Trial Client`, Email the client's address, any
   Phone, tick "I agree to the Terms of Service" → **Send request**. The lead lands in
   the broker's Trips, under New: the email matched their client.
8. **Unlink the client, then link them back** (super admins). Yours: **Directory** →
   **Guests** → open Trial Client → Details' **Broker** row reads "Client of testbroker
   broker" → its **⋯** → **Unlink** (in red) → **Unlink**. It reads "KOS" now, and their
   Activity says so.
   - The broker's: **Clients** no longer lists them, but their trips stay the broker's,
     in Trips and Earnings.
   - Yours: a new trip for Trial Client now reads "Me" in Assigned to.
   - The Broker row's **⋯** → **Move to a broker…** → testbroker broker → **Move**
     links them back. Move to another broker lists only brokers who take clients, and
     the trial has one.
   - A plain admin sees the Broker row with no ⋯.
9. **The broker's calendar.** The broker's: **Calendar**. Their own trips, and their
   holds, show the guest. Everything else reads "Busy" with its hours and opens nothing.
   Find a free boat says "Busy" and the hours for a busy boat, blocks included.

| Page | Worth trying |
|---|---|
| **Trips** | <ul><li>One list of the leads and trips assigned to them: no Mine · Unassigned · All pills, no Claim and no Assigned column.</li><li>New trip or lead has no Discount, Assigned to or "I already have the owner's OK", and a charter typed under the boat's rate can't be saved.</li><li>The guest box finds only their own clients. Type the email of a guest who isn't theirs and save: it says "Already a KOS guest. Ask the team." and makes nothing.</li></ul> |
| **A trip** | <ul><li>Until it's booked (Requested or Quoted): change the details, the boats and the price, add a note, send the quote again.</li><li>No Record payment, Answer for the owner, Ask again, Captain or Crew, Discount, Mark lost, No-show, Reopen or Cancel. The owner line reads "the owner", and "The KOS team confirms with the owner." while an answer is out.</li><li>Once it's booked: no pencils. Email or Text to the guest, and the pay link, still go.</li><li>The timeline has no team alerts, and only their own commission's lines.</li></ul> |
| **Earnings** | <ul><li>Owed to you, Paid this year and Your rate.</li><li>A row per trip: Estimate, Owed or Paid, opening the trip.</li></ul> |

No owner's name shows anywhere in the broker portal. Search finds only the broker's own
trips and leads. The bell lists only what they can do themselves on their own: a lead or
a trip request to answer, a quote about to lapse, a balance that's overdue.

---

## 6. Signing in, and adding a person

Signing in takes each person to their own place (BUSINESS-RULES 2.2):

| Who | Lands on |
|---|---|
| Super admin, admin | The admin |
| Broker | The broker portal |
| Owner or Manager | The owner portal |
| Captain | The captain dashboard |
| Crew | Crew trips |
| Guest | Their profile |

Someone with several goes in that order. A page they were on the way to comes first.

**Before you start**
- **Use a private window for everyone but you,** so your main window stays signed in as
  you. Sign out there (the avatar → Sign out) before the next person.
- **Four team logins have a password but an unconfirmed email:** Luke's, two other
  admins' and the test broker's. Signing one of them in with an email code confirms the
  email and deletes its password, and Google refuses them ("This email already has an
  account…"). Use their passwords. Try a code on one only on purpose.
- **Sign-in emails reach nobody.** They go to Resend's test inbox. The terminal running
  `npm run dev` prints each code and each link, and each email's whole text under a
  line like `[dev] "You've been added to KOS Yachts" for …`, which ends "went to
  delivered@resend.dev instead".
- **Text codes are off.** Code by text says "Text codes are off outside production", so
  its "Send a new code" can't be tried here.
- **Not on the trial:** a Manager of an owner, or someone in only KOS fleet's own
  account. The database tests cover both.
- **This computer counts as one network.** Here that allows 3 codes per email address
  and 20 in all every 10 minutes, 5 sign-ups an hour, 5 password sign-ins a minute, and
  3 Forgot password emails every 10 minutes. When one runs out, wait or use another
  address.

**1. Where each person lands.** In the private window, open
`http://localhost:3000/sign-in` and sign in as each in turn:
- **you** (a code, Google or your password; Luke, your password only): the admin's
  Dashboard. You're an Owner of Test Owner too, and the admin comes first.
- **the test broker,** with **Password**: the broker portal's Trips. No password for
  it? **Forgot password?** with its address prints a reset link in the terminal.
  Choosing a password there signs you in and confirms its email, so a code is safe
  after that.
- **the test owner,** `owner-listing-test@kosyachts.test`: the owner portal's Overview.
  Its email is confirmed, so a code is safe: use one.
- **a new guest:** a spare address of yours, like `you+guest@gmail.com`, with **Email me
  a code**. The code makes the account, and you land on its profile.

**2. A page you were going to comes first.** In the private window, signed out, open
`http://localhost:3000/admin/money`. Sign in as you: you land on Money, not the Dashboard.

**3. Signed in already.** In your own window, open `http://localhost:3000/sign-in`: it
goes straight to the Dashboard. `http://localhost:3000/sign-in?callbackUrl=/admin/boats` goes
to Boats.

**4. A door that isn't yours.** In the private window:
- Signed in as the new guest, open `http://localhost:3000/admin`: "You don't have
  access to that page.", with a **Your profile** button and **View the website**.
  `/brokers` and `/owner` send the guest back to their profile.
- Signed in as the test broker, `/owner` sends you back to the broker portal, and
  `/admin` shows the same page with a **Broker portal** button.

**5. The menus.** In the admin, your avatar has Your profile, Switch to Owner portal,
View the website and Sign out. On the website (**View the website**), the avatar menu
lists Admin, then Owner portal. The test broker's avatar has Your profile and no Switch.

**6. Invite a staff member, and follow their email.** Yours: **Settings → Workspace
members → Invite member** ("Invite a workspace member") → First name, Last name, Email a spare address (`you+staff@gmail.com`) → the
**Admin** card → **Send invite**.
- It says "Invited. We emailed … how to sign in." They're under **Invited** with "Hasn't
  signed in yet · invited … by" you, **Resend invite** and **Withdraw** on the row. Their
  page's Login details show the Admin badge and "Workspace member" for Access and "Not signed in yet" for
  **How they sign in**.
- The terminal prints the email: "You've been added to KOS Yachts as an admin.", a
  **Sign in with a code** button to the sign-in page, and a smaller **Or choose a
  password** link. The line `[auth] account setup link for …` is that link.
- It also prints the super admins' email about it, one per super admin, you included:
  `[dev] "Access change: … invited as Admin" for …`, saying who invited whom, the
  access, when, and Open in admin. Every change to a staff or broker login sends one
  (steps 7 and 10 too).
- In the private window, sign in with that address by code. You land on the admin. Their
  page now reads "Code by email", and the ⋯ has **Send a link to choose a password**.

**7. Choose a password from the email.** Add a broker: **+ → New person** → **Broker**
→ names, a spare address (`you+broker@gmail.com`) and Commission % `10` → **Add**: the
email says "as a broker". (Staff are invited from Settings → Workspace members now.) In the private
window, signed out, open the link after their `[auth] account setup link for …`. The
page reads "Choose a password" and "You'll be signed in straight away." Type a strong
password you don't use anywhere, twice → **Save and sign in**: you land on the broker
portal.
- Finishing a link signs that window in as the link's owner, whoever was signed in
  there, so never finish one in your own window. Opened in your own window, the page
  says above the form that you're signed in as you and it would sign you in as them.

**8. A new captain.** Yours: **+ → New person** → **Captain** → names and a spare
address → **Add**. It says "Added. Their set-up email goes once you save their profile."
and opens **Make … a captain** on their page.
- **Make a captain** asks for notes only (they can stay empty): "Captain profile saved.
  We emailed them how to sign in." The terminal's email says "as a captain". The
  license goes in Captain details on their page.
- Sign in as them by code: you land on the **Captain dashboard**. Their avatar menu on
  the website has Captain dashboard.
- Closed without saving, the form sends nothing; their ⋯'s **Send set-up email** sends
  it later.

**9. Forgot password, for a guest with no password.** In the private window, signed
out, on the sign-in page: **Password** → **Forgot password?** → the new guest's address
→ **Send reset link**. The page says "Check your email" whoever you type. The terminal
prints "Choose a password for your KOS Yachts account", never "created for you". A
login with a password gets "Reset your password" instead.

**10. Deactivate someone.** Yours: **Settings → Workspace members** → the staff member from step 6 →
**Manage → Deactivate → Deactivate** (or their page's **⋯ → Deactivate**).
- In the private window, sign in as them by code. The code still prints. Once it's typed:
  "This account has been deactivated. If you think that's a mistake, contact us at
  contact@kosyachts.com."
- Their ⋯ has no password email now. Forgot password for their address sends nothing:
  the terminal prints `[auth] user … is deactivated: no password email sent`.
- **Manage → Reactivate** (or **⋯ → Reactivate**) undoes it.
- Each prints the super admins' email: "Access change: … deactivated", then "… reactivated".

**11. Sign up as Al Wu.** In the private window, open the sign-in page. A spare address
→ **Email me a code**, then type the code the terminal prints → **Continue**. **Complete
your account** shows:
First name `Al`, Last name `Wu`, a phone number → **Continue** takes you to your
profile. Leaving the phone empty, or typing `123`, is refused. (The old
`/sign-up` address opens the sign-in page.)

**12. The code limit.** Signed out, on the sign-in page: a spare address → **Email me a
code**, then **Send a new code** twice. The next **Send a new code** says "Too many
tries. Please wait a few minutes, then ask for a new code." Another address still gets
one.

**13. Tab titles.** The FAQ page's tab reads "Help & FAQ | KOS Yachts", once.

**Adding brokers, captains and crew; deleting people** (since 2026-11-06)

**14. Add an outside broker, and follow their email.** Step 7 added one; try what it
refuses. Yours: **+ → New person** → **Broker** (only a super admin sees it):
- Commission % is required: left empty, the sheet won't save (with no rate, their
  trips would earn nothing).
- The same address as step 7: "They're already a broker: open their page.", with
  **Open their page** under the Email field. Nothing is made and no email goes.
- Your own address: "That's a KOS team login, and admins don't earn commission."
- The new guest's address from step 1: "They already have a login: open their page and
  turn on Broker in Access."

**15. The Broker panel.** Open the broker from step 7 (**Directory → Brokers**).
- The **Broker** panel: Rate 10%, Zelle Not set, Owed "Nothing owed right now", Paid
  this year, Clients "None yet", and a **Commissions** link (Mark paid stays there).
- **Rate** pencil → `12` → **Save**: their Activity has the change. **Zelle** pencil →
  a spare phone or email → **Save**. In the private window, signed in as them,
  **Earnings**' Your rate reads "Paid by Zelle to …".
- **Money → Commissions → Broker rates** lists them, read-only, "12% · Paid by Zelle";
  the name opens their page.
- Login details' **Access** has only Broker (on or off); staff are Settings → Workspace
  members, which refuses a broker: "They're a broker. A login is a workspace member or a
  broker, not both: turn Broker off on their Directory page first."
- The test broker's page, after section 5, has the same panel with Owed and Paid this
  year as Commissions shows them, and a **Clients** tab on the right listing Trial
  Client.

**16. Make a guest a captain with just a name, then Stop.** Open the new guest from
step 1 (**Directory**, search their address) → **⋯ → Make a captain** → notes empty →
**Make a captain**. They get the Captain chip, and Captain details shows no license.
- Open Trial Client's trip from section 5 (Reserved) → **Assign captain**: the picker
  says "No license expiry on file" beside them, and choosing them is refused ("…license
  expiry isn't on file: add it to their captain profile first.").
- Back on their page: Captain details → **License runs out** → a day next year →
  **Save**. Now assigning them on the trip works.
- Their **⋯ → Stop being a captain** (red): "Stop … being a captain?", with the trip
  listed and "They'll be taken off it and told, and it will need a new captain." →
  **Stop being a captain**. The toast: "No longer a captain. Taken off KOS-…: it needs a
  new captain." The trip has no captain, the terminal prints the email telling them,
  and their ⋯ offers **Make a captain** again (the license is kept).

**17. The crew page.** The same guest → **⋯ → Make crew** → **Make crew**. On Trial
Client's trip → **Add crew** → pick them → save. In the private window, sign in as them by code:
you land on **Crew trips**, listing that trip, and the avatar menu has Crew trips. Then
yours: their **⋯ → Stop being crew** lists the trip → **Stop being crew**: "No longer
crew. Taken off KOS-…."

**18. Delete a test guest.** **+ → New person** → **Guest** → Name `Delete Me`, nothing
else → **Add** → their page → **⋯ → Delete guest** → **Delete**. You're back on the Directory,
and they're gone. (The delete is logged on you, but no page shows that line yet.)
- Trial Client has no Delete (they have trips). Neither does anyone with a trip, a lead,
  a message sent, an unsubscribe or a STOP, a yes to texts, or a place on an owner's team.
- A broker's client is a super admin's to delete; an admin reads "They're …'s client: a
  super admin can delete them."

**19. A broker record with no login.** **Directory → Everyone** → the row with Broker and
"No login" (the trial has one until someone deletes it; nothing makes a new one now).
**⋯ → Deactivate** → **Deactivate**: the red Deactivated chip, and its Activity says
so. **⋯ → Reactivate** brings it back. **⋯ → Delete broker** →
**Delete**: it's gone from the Directory. A record with commissions or clients has no Delete
broker.

**20. Deactivating a broker lists their trips.** The test broker's page (after section 5)
→ **⋯ → Deactivate**: the dialog lists their open trips, which "stay assigned to them".
**Cancel**: keep the test broker active for the rest of this guide.

**Owner setup and invites** (since 2026-11-09)

**21. A new owner, invited with one save.** Yours: **+ → New owner** → Name `Trial
Owner Co`, Type Business, Contact email a spare address of yours (like
`you+owner@gmail.com`), nothing else. **Send invite** appears, on, once the email is
typed → **Create owner**: "Owner created. Invite sent." The terminal prints the invite
email. With no email there's no Send invite, and nobody is emailed.
- The owner's page on a phone (or a narrow window): **Team**, with the open invite,
  comes first; it moves back once someone joins.
- The Contact email row reads "Gets every booking request. Once someone has joined, it
  gets them without the pay."
- A boat's **Change** (Set owner) → **New owner**: How they're paid says optional, and
  saves left empty.

**22. Accept it every way.** Open the invite's **Accept** link in a private window.
- It says "The invite is for y•••@gmail.com", with **Email me a code** first. The code
  goes to that address (the terminal prints it) → you're signed in, back on the invite,
  and joined straight away, landing in **/owner**.
- Try the others on more invites (Resend from the owner's Team, or a new owner each):
  **Create a password** (name, phone optional, password; the email is the invited one,
  partly hidden), **Continue with Google**, **Code by text**, **Sign in with a
  password** and its **Forgot password?** (the emailed link's password form comes back
  to the invite and joins).
- Signed in as someone else (your own login) and opening an invite: "You're signed in
  as …" and **Not you? Sign out**, which leaves you on the invite, signed out.

**23. The contact email still gets requests.** With someone joined (step 22), move a
test boat to Trial Owner Co (**Set owner**), then make a website request on it.
The terminal prints the ask twice: to the person who joined, with "You earn", and to
the contact email, without the pay (a text to the contact phone, if the company agreed
to texts, leaves the pay out too).

**What owners see of the guest** (since 2026-11-09)

**24. The guest's details, for Owners and Managers.** After step 23, both asks list the
guest (name, email, phone if they gave one) and **Trip price** under The charter. The
text has none of them.
- Open the ask's **Answer** link in a private window (no sign-in): The guest shows the
  first name only, with "Their email and phone, and the trip price, are in the owner
  portal."
- **Open as owner** on Trial Owner Co → Overview: the request card shows the guest's
  name, their email and phone (tap to write or call) and **Trip price**, beside "You'd
  earn". The charter page has **The guest** (name, email, phone, Trip price). Charters
  lists the guest's name on the row, and the boat's Calendar shows their first name
  (a screen reader hears the full name).
- As a Manager (invite one from Team, accept in another private window): the same guest
  and Trip price, and no "You'd earn", no Earnings tab. Team describes the role as
  "Boats, calendar and charters. No payouts or earnings."

**Every booking asks the owner** (since 2026-11-10)

**25. Pay first, then the owner, then the team.** (0098 is on the trial since
2026-11-10.) On Trial Owner Co's boat (step 23) turn
**Instant book** on in Booking rules (it no longer asks for Pre-approved), then book it
as a guest and pay with a Stripe test card. Instant Book is paid in full: there is no
deposit (BUSINESS-RULES 8.2).
- The receipt says "We're confirming your date with the boat and will email your
  confirmation, usually the same day." The trip page reads **Your date is reserved**:
  "We're confirming it with the boat."
- The terminal prints the owner's ask: "The guest has paid. KOS Yachts confirms the
  booking once you say yes." The trip in admin is Reserved, with the owner line "Asked
  … · answer by …".
- Answer **Yes** from the link (or **Answer for** on the trip page), then assign a
  captain: the trip becomes **Confirmed** and the guest gets the confirmation.
- Again on a second booking, but answer **Can't do it**: the trip stays Reserved, no
  dates are blocked, and Needs you shows "… can't do KOS-…" with **Offer another boat**;
  refunding is a super admin's.
- A website request on an owner's boat with no net (clear it in Rates) still asks the
  owner at once, with no "You'd earn".
- On a staff trip, **Ask {owner} and send**, then pay before the owner answers: the
  terminal prints "The guest paid: can … do …?" with the same answer link. Answer
  **Yes** from it.
- A KOS fleet boat: book it, pay, and the owner line reads "Owner not set up: call them
  and record their OK"; Needs you shows **Call {boat}'s owner** with **Record their OK**.
- The owner portal's boat page has a **Rates** tab, with no "Ask me before each
  booking". The New boat and Set owner sheets have no Owner approval choice, and the
  Boats list has no Owner approval filter.

**Money out waits for a super admin** (since 2026-11-10; 0099 is applied to the trial)

**26. Approve, then Release.** You need a super admin login (Luke's or yours) and a
trip on an owner's boat that is over and paid.
- **Approve.** Open the owner face of Trial Owner Co (or the trial's "Test Owner", paid by
  direct deposit). Money starts with "Waiting for a super admin's approval: Zelle … ·
  Nothing is paid to it until then", even for their first Zelle or bank; the header's
  "Paid by …" adds "· waiting for approval". As an admin (not super) there's no Approve,
  and Needs you's "Approve {owner}'s payout details" reads "Waiting for a super admin".
  As a super admin press **Approve**: the dialog says to call the owner first; after it
  the row is gone and the owner's timeline has "Payout details approved: …".
- **Release (direct deposit).** For "Test Owner"'s trip that's over: Money > To pay lists
  it under **To release**, and Needs you has "Release Test Owner's $…". Press
  **Release** and confirm: it moves to **Released**, "releases {the next morning}". The
  morning's `owner-payouts` run deposits it in Stripe test mode, or run it now:
  `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/owner-payouts`.
  Before you press it, the run sends nothing.
- **Change the Zelle as the owner.** **Open as owner** is read-only, so sign in as the
  test owner instead (step 22), go to **Earnings** → How KOS pays you → edit the Zelle.
  It reads "Waiting for KOS to approve this Zelle". The terminal prints the team's alert
  ("Nothing is paid to it until a super admin approves it …") and the owner's email ("KOS
  Yachts checks a new Zelle or bank before paying it …"). Back as the super admin: on
  Money > To pay, the owner's Zelle row has **Approve their Zelle** instead of Mark sent,
  and Mark sent with Zelle is refused, until you Approve it on the owner face.
- **Earnings** (as the owner): no "the day after each charter"; a charter over and not
  released reads **To be released** · "Paid to your bank •••… once KOS releases it", and
  the next payout counts only released charters.
- **Commission.** On a broker's booked trip, the money card reads "10% of the trip price";
  the broker's Earnings rate line reads "Of the trip price · Paid by Zelle".

Afterwards, delete the test owner and logins (their **⋯**), as in step 18.

---

## 7. Try trip messaging

Each trip has one conversation between its guest and the KOS team, with the trip's key
updates in it (`docs/PORTALS.md` 3.6). You need two windows: the guest in a private
window, and you, the admin, in a normal one.

**Live updates.** Neon Realtime needs Postgres 18 and the trial's project is on 17, so
for now an open thread or list checks for new messages every 8 seconds, and as soon as
you come back to the tab. The counts in the top bar and the profile check every minute,
and catch up at once when you send or open a thread. Messages appear instantly once the trial moves to a Postgres 18 project
with Realtime on (`docs/BACKLOG.md`, "Left open by messaging").

1. **A trip for a guest.** Yours: **+ → New trip or lead**, a new guest with a second
   email of yours (like `you+guest@gmail.com`), a boat and a date → send the quote. The
   trip page has **Messages** between Trip details and the Timeline, with "Quote sent:
   $…" across the middle in small type.
2. **The guest signs in.** In a private window, open the site → **Sign In** with that
   email (the code is in the terminal). The avatar shows a 1, and so do **Messages** in
   its menu and in the profile rail: the quote. **My trips** → the trip → **Messages**:
   "Quote sent: $…". Opening it clears the 1.
3. **The guest writes.** The private window: "Can we bring a cake?" → Enter. It shows at
   once, faded with "Sending…", then with its time, on the right.
4. **The team reads it.** Yours: the circle beside the bell shows a 1 (open any page).
   Click it → **Messages**: the trip's number, the guest, "Can we bring a cake?", bold
   with its count. Open it: the trip page, at Messages; the count goes. Another admin
   would see it gone too: the team shares one read mark.
5. **Answer.** Yours: "Of course!", Shift+Enter, "We'll have a cooler on board." →
   **Send**. The private window: within 8 seconds it arrives on the left with your name.
6. **Updates.** Yours: **Record payment** (the deposit, Zelle). The private window: the
   trip's Messages shows "Payment received: $…". Add a note on the Timeline: nothing
   shows to the guest. Change the price with **Tell the guest** unticked: nothing shows
   either.
7. **Their Messages.** The private window: **Messages** in the profile rail lists the
   trip with its boat, number and date and the last line.
8. **The email.** The 15-minute job sends "You have a new message about your trip
   KOS-…" when a line has waited 10 minutes unread (at most once an hour per trip). It
   runs only on the live site; here, write to the guest, close the private window, wait
   10 minutes, then run it by hand in a terminal:
   `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/tick`
   (`CRON_SECRET` from `.env.local`). The terminal prints the email, held for Resend's
   test inbox. Its **Read the message** link signs the guest in and opens the trip's
   messages.
9. **Nobody else.** The test broker sees Messages only for their own clients' trips,
   and a guest only their own trips.

There are no attachments, no editing or deleting, and no texts yet (BACKLOG, "Left open
by messaging").

---

## 8. Finance

**What to try.** Money > Financials, as a super admin and as an admin:
- Month, Year and All time, the arrows, and a region when there's more than one to pick
  from. The statement's All trips, Owners' boats and KOS fleet, then By trip, By month or
  By year, and Export CSV.
- As a super admin: Company. Add an amount once and one every month, remove the one-off,
  and change or end the monthly one from a month. An admin sees no Company panel.
- Right now and Owed to owners (the Dashboard no longer repeats these figures).

**Keeping the figures current.** Each trip's money is kept worked out in a table for the
reports, and worked out again after every money change. On the live site a 15-minute job
catches up anything missed and a daily one checks every trip. Neither runs here, so run
these in Terminal in `~/kos-app` on Aidan's machine (the script needs `PROD_DATABASE_URL`
in `.env.local`):
1. After pulling code that changes how money is worked out: `npm run db:figures` works out
   again every trip that is behind.
2. `npm run db:figures -- --check` changes nothing. It ends "All current.", or names each
   trip and figure that's off and ends "Not current."
3. After changing money in the database by hand, step 1 isn't enough: a hand edit doesn't
   mark the trip as behind. Run step 2; a trip it says "differed" had its money changed
   outside the app's own steps, and `npm run db:figures -- --all` repairs it. Note what was
   done to it.

A page that adds trips up says when some are "being recalculated": step 1 clears it.

---

## 9. Not built, or waiting on a decision

**Waiting on you** (BACKLOG, "Waiting on Aidan"):
- whether the owner contact follows the main owner. Until then, the owner's Contact
  details and Notifications aren't in their account menu.
- what + → New owner should open
- whether Fill nets should mark the rates it fills "Set by hand"
- whether to keep the extra code renames
- the commission on a cancelled trip (with Luke). Built as: the broker's rate on what
  KOS kept after refunds.
- a broker made an admin: their unpaid commission is cancelled at the next change to
  each trip. One login can't be both since 2026-11-06, and a former broker's page shows
  what they're still owed, but the rule itself is open (L4)
- a broker fixing a typo in their own client's details once the client has a login
  (today only the team can)
- the spelling of Chris's name (Klain or Klein), with Luke
- Luke's list: moving boats to their owners, trip 1003's payout, the 7 boats with no
  rate
- Undo after a Needs you action
- messaging and marketing, a talk with you: offers by text, and a live chat. (Marketing
  email is decided, 2026-12-23: it's on for everyone who gives their email, a line by the
  button says so, and there's no box to tick.)
- the sign-in calls (2026-11-06): one order in every menu (Broker portal before Owner
  portal), 30 tries at a code per network, and Google's "already has an account" words
  on the sign-up page
- the night pass's calls (2026-10-30): the light owner portal, deleting a login (since
  2026-11-06 the same rule covers a guest record and a broker record with no login: only
  with nothing on them), what
  a broker preview shows, where a record's hero buttons go, one set of words across
  pages, and the data to clean with Luke. `docs/SCHEMA-REVIEW.md` answers whether the
  schema makes sense.
- the sign-in review's calls (2026-10-30): holding Zelle payouts after an owner changes
  their Zelle, turning Neon Auth off, and the small cleanup migration. (The "Confirm my
  email" link is gone: an email is confirmed by a code typed while signed in. A password
  sign-up shows that step right away, with Later; profile's Verify opens it too.
  Changing your email is by code as well: your current address's code first when it's
  confirmed, then the new address's.)
- Financials' questions for Luke (2026-11-18): what the month's headline is, whether the
  company take includes KOS net, the sheet's sources and categories, and the rest. Each
  is built on a default until then.

**Not built yet:**
- on To collect: Last reminder, and Paid but the dates were taken
- a daily bell row when Stripe's balance is short (it shows only on To pay)
- a different commission rate for one trip
- Download statement on the admin's owner face

**Can't be seen here:** the automatic jobs (reminders, escalations, closing old leads,
late-job warnings) run only on the live site. Real texts are off.

---

## 10. How to write notes

For each thing you notice, write down:
- [ ] **the page** (the address, or "Money > To pay")
- [ ] **what you did** (clicked, typed, on a phone or a laptop)
- [ ] **what you expected**
- [ ] **what happened** (a screenshot helps)
- [ ] **how much it matters:** broken, wrong, or just taste

Phone or laptop matters: say which, or try both.
