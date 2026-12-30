# KOS admin, owner and broker portals

_Status: **Approved** (Aidan, 2026-10-25), with the default for each question in section
14. **Waves 0 to 5 are built** on `dev` (2026-10-26 to 2026-10-27, see 13.1 and
13.3 to 13.7). They aren't live: prod moves over at the cutover._

**How to read it**
- Sections are numbered (7.4, 9.3) so you can point at one.
- "Rule 11.2" means `docs/BUSINESS-RULES.md` rule 11.2. "Luke #16" means item 16 in its
  section 16.
- Sample names, boats and amounts are made up. Dates are late 2026.
- It's written from three competing designs, the judges' scores, and the audits of the
  `dev` branch. Where this differs from a design you saw, this wins.

---

## 1. Why the new app feels "different, not better"

- **Each idea has two to four homes.**
  - People live in Customers, Users, Marketing > Contacts and a hidden Owners page.
  - New leads come in through Inquiries and through Trips > Requested.
  - A trip's money is spread over three panels (Breakdown, Payments, Economics).
- **"Owner" means two things.** On the board and the inquiry pages it's the staff
  member. Everywhere else it's the boat's owner.
- **The pills hide their names.** Ten pills show only an icon until you hover, so Trips,
  Inquiries, Customers and Users look alike.
- **The owners aren't in the data yet.** 223 of 224 boats sit on the house account, and
  544 of 548 rates have no owner net. So owner pay, owner confirmation, payouts and
  commissions have almost nothing to act on.
- **The app doesn't chase anyone.** Staff phone owners for their OK, retype every reply,
  hunt for Zelle payouts owner by owner, and never see a commission.

This proposal fixes all five:
- one home per thing
- one word per idea
- six labelled pills
- the real owners loaded before owner confirmation turns on
- the app doing the asking, reminding and paying

---

## 2. Principles and words

### 2.1 Principles
1. **One home per thing.** A lead or trip lives in Trips, a person in the Directory, a boat in
   Boats, a dollar in Money. Other screens link to that home; they don't copy it.
2. **The next step is a button, not a sentence.** It's gold, it's a verb, and it often
   has a name in it ("Send Maria the balance link"). When nothing needs doing, there's no
   gold button.
3. **The app chases, staff decide.** Asking owners, reminders, expiries, payouts and
   commissions run on their own. Staff hear only about what failed or needs a person,
   in the bell.
4. **Money reads top to bottom in one card:** guest pays, owner gets, captain and costs,
   KOS keeps, broker commission, Stripe fees, KOS net. Every line says when the money
   moves.
5. **You edit where you read.** Each record has one page. Rows save on their own. No
   separate edit pages, no review queues.
6. **An owner can do everything from a text.** One tap opens the request, one tap
   answers.
7. **Every number has a reason.** No totals for the sake of it, no subtitles, no eyebrow
   labels, no emojis, no tinted icon circles.

### 2.2 The words
One word per idea, on every screen, in every email, in the assistant and in the docs.

| Today | New | Means |
|---|---|---|
| "Owner" for the staff member (board, inquiries, Log sheet) | **Assigned** | The staff member working the deal |
| "Owner" for the boat's owner | **Owner** | Only ever the boat's owner (a person or a company) |
| Customer, User | **Person** | Anyone KOS deals with. Their roles are chips: Guest, Owner, Captain, Crew, Broker, Admin, Super admin, Operations, Finance, Marketing. A login is a fact on their page. |
| Inquiry | **Lead** | A question with no boat or price yet |
| House account, "KOS Yachts" | **KOS fleet** | The owner record for boats KOS itself owns |
| Economics + Breakdown + Payments | **Money** (one card) | |
| "KOS revenue" (`kosRevenueCents`) | **KOS keeps** | Guest pays, less owner pay, captain, add-on and trip costs, tax |
| "KOS keeps" (`kosKeepsCents`) | **KOS net** | KOS keeps, less broker commission and Stripe fees |
| "Charter value" | (removed) | It was the guest total, mislabelled |
| Markup | **Margin** | A rate's guest price minus the owner's net, set as a % per boat |
| "Record the owner's OK" | **Answer for the owner** | Staff record a yes or no the owner gave by phone or text |
| (none) | **Client** | A guest who is one broker's own (BUSINESS-RULES 2.6). The broker's screens say "client"; the team's say "Client of Coastline Concierge", or "KOS" for KOS's own guest |
| "Booked", "Held" on a broker's calendar | **Busy** | Anything on a broker's calendar that isn't theirs: a trip, a hold or a block |
| "On its way", "In your Stripe", "To be paid" | One set of payout words (8.7) | |

**In code too.** In one change, rename `kosKeepsCents` to `kosNetCents`, then
`kosRevenueCents` to `kosKeepsCents`. Do it in two steps so the type checker catches
every use, and the code's words match the screen's.

**Whose clock.** Guests and owners always read a time with its zone ("11:00 AM–3:00 PM
EST"). Staff read a boat's time with its zone only when the boat's clock isn't the team's
("1:00 PM CST"). A deadline staff act on, and when something happened, is on the team's
clock. UI-GUIDE (Text) names the helpers.

---

## 3. Admin: what goes where

### 3.1 The top bar
```
[logo  Admin · Thu Nov 5]   Dashboard  Trips  Calendar  Boats  Directory  Money  Marketing     (search) (+) (bell) (messages) (gear) (account)
```
- **Seven pills, always labelled** (Marketing since 2026-12-22, at Aidan's ask; Trips and
  Calendar may be combined later). Drop the icon-only hover in `NavPill.tsx`. Six labels
  with icons fit at 1280px. Seven don't fit beside the controls below 1280px, so the
  admin's seven stay in the track under the top row until `xl`, join the row there as
  labels, and show their icons from 2xl (1536px). A row that still doesn't fit scrolls
  sideways with a fade rather than running under the controls.
- **Below `lg`** (below `xl` for the admin's seven): the pills sit in a frosted track
  under the top row, Marketing last among them, and scroll sideways when they don't fit;
  below `md` Settings is the track's last pill (UI-GUIDE, Top bar). Search, + and the
  bell stay in the top row. Marketing's lone pill shows only from `lg`, in the row.
- **Brokers** get their own portal with four pills (section 5).
- **Each role sees its own bar** (since 2026-12-21, BUSINESS-RULES 13.11). Every pill,
  settings or Marketing section, + item and search row names the permission its page or door needs, and
  the layout shows only those the viewer's role holds. Admins and super admins see the
  whole bar. Operations see the six daily pills, every + item and the bell. Finance see
  Dashboard, Trips, Calendar, Directory and Money and the bell, with no + (they start
  nothing) and no Boats. Neither sees Marketing. Marketing see the Marketing pill alone:
  no +, no bell, no Messages and no gear (they have no settings section).
- **Where each role starts:** the Dashboard for admins, super admins, Operations and
  Finance; the Marketing pill, on its Calendar (`/admin/marketing/calendar`), for
  Marketing. Signing in, `/admin` itself (the proxy redirects), the logo and "not for
  your role"'s back button go there.

### 3.2 The pills

| Pill | What it holds | What was merged in or removed |
|---|---|---|
| **Dashboard** `/admin` (Today until 2026-11-19) | <ul><li>Upcoming trips from today, with Luke's four tabs: Next 30 days, Next 7 days, Not ready, Balance overdue (9.1)</li><li>With money (admins, super admins, Finance): the period's Performance (GMV, Expenses, Revenue, Trips) across the top, then where bookings come from and broker commissions beside Upcoming trips, for a month, a year or all time</li><li>Without money (Operations, or Hide money on): a Trips chart and where bookings come from, counts only</li></ul> | <ul><li>Removed: the greeting and its emoji, Total users, Total boats</li><li>`DeskCalendar` moves to the Calendar pill</li><li>`NeedsAttention` became Needs you, which lives in the bell</li><li>2026-11-19: the hero, Needs you, Next 7 days, Business and Recent money gave way to the dashboard</li><li>2026-12-21: rebuilt for the staff roles, with the Hide money switch</li><li>2026-12-27: Cash position and Owner payouts came off (both are on Money > Financials), and Upcoming's day strip</li></ul> |
| **Trips** `/admin/trips` | <ul><li>**Every lead and every trip in one list**, from the first message to Done</li><li>The trip page and its lead face</li><li>The composer</li></ul> | <ul><li>**Inquiries is merged in.** A lead is the first stage of this list.</li><li>"Log an inquiry" and "New trip" become one door</li><li>The staff "Owner" column becomes Assigned</li><li>The Trips calendar view moves to Calendar</li></ul> |
| **Calendar** `/admin/calendar` | <ul><li>A boats × days grid</li><li>**Find a free boat:** date, time, length, guests</li><li>Click an empty cell to start a trip there</li></ul> | <ul><li>The Trips calendar view, `DeskCalendar`, the per-boat calendar page and the showcase heat map: four calendars become one component</li></ul> |
| **Boats** `/admin/boats` | <ul><li>The fleet list with ops filters: region (or none), owner, live, needs setup, no nets, insurance due</li><li>Tick boats to give them all one region (Set region), or put the hidden ones on the site (Put live)</li><li>One boat page with calendar, rates and margin, rules, listing, trips and insurance</li></ul> | <ul><li>The showcase page, the edit page (3 separate saves), the calendar page and the create page become one page and a sheet</li><li>The public-search filters (price, year, sleeps…) are removed</li><li>The "Owners" header button is removed</li></ul> |
| **Directory** `/admin/directory` (People at `/admin/people` until 2026-12-21) | <ul><li>**Everyone KOS deals with**, filtered by role chips</li><li>The person page, and the owner face for owner records</li></ul> | <ul><li>**Customers, Users and the hidden Owners page**</li><li>Broker records, which had no page</li><li>Marketing > Contacts was its Mailing list view until 2026-12-21; it is Marketing > Mailing list now</li></ul> |
| **Money** `/admin/money` | Tabs: **To collect · To pay · Commissions · Financials** (Report until 2026-11-18) | <ul><li>New</li><li>Takes in the Owners page's "Owed now" column, the desk's "Outstanding balances", Zelle payouts recorded one owner page at a time, and the monthly roll-ups</li></ul> |
| **Marketing** `/admin/marketing` (since 2026-12-22) | A left rail of sections, like Settings (3.3): **Calendar · Campaigns · Offers · Mailing list · Blog** (Calendar and Offers since 2026-12-23) | <ul><li>Campaigns and the Blog were Settings sections from wave 1 (2026-10-26); they and the Mailing list moved here on 2026-12-22 (Aidan: "Don't put marketing in settings")</li><li>An Overview was here for a day and went on 2026-12-23 (Aidan: "we don't need the overview page")</li></ul> |

**Add-ons sit behind the gear;** it's set up once. Marketing is the one pill that isn't a
daily noun: the team that sends campaigns and posts works there, and Marketing (the
role) has nothing else.

### 3.3 Gear, Marketing, +, search and the bell
- **Two areas are made of sections, each with a left rail:** Settings (the gear) and
  Marketing (the last pill). One component draws both (`SectionFrame`, UI-GUIDE): the
  area's name over one list of its sections, no group headings. Each section is its own
  page, titled with its name, and a section with something to make has its gold New … in
  that title row. Below lg the rail is one row of pills above the page, scrolling
  sideways. The editors (a post, a campaign, an offer) and one offer's page have no rail:
  full width, with a back arrow.
- **Gear → `/admin/settings`** (a left rail since 2026-12-21; it was a row of pill tabs):
  - **Business rules:**
    - service fee, deposit, balance due, quote hold
    - **owner answer window** (new)
    - reminders, alerts, rounding, mailing address
  - **Workspace members** (since 2026-12-21; called Team until 2026-12-22): KOS's own
    staff (3.5).
  - **Add-ons:** the catalog. The add-on dialog's Delete shows only to admins and super
    admins (`boat:delete`, as deleting a boat; since 2026-12-22). Operations have no
    Delete and switch an add-on off with Active.
  - **Regions:** where KOS takes trips. One row per region: its time zone, its season (All
    year, or its first and last month) and its boats, live and hidden, beside an On/Off
    switch that saves at once. One with live boats stays on. A super admin adds one with
    **New region** and edits one with its pencil, both in a side sheet (name, time zone,
    season); for anyone else the panel reads "Read-only". A region with boats or trips
    keeps its time zone. When boats have no region a line says how many, with a link to
    them. Every change is logged.
  - **Automations:** a read-only list of each job's last run. Nobody has to watch it;
    failures go to the bell (10.3).
  - **Automated emails** (`/admin/settings/emails`): the emails guests, boat owners and
    captains get by themselves, each with when it goes. A row opens the email's own page:
    From, Subject line, Preview text and the email itself (Desktop or Mobile), filled with
    sample details, with **Send test email**. Read-only: the wording is in the code. The
    welcome email isn't here (it's Marketing's), nor are sign-in codes, a staff reply,
    texts or team alerts.
- **Marketing → `/admin/marketing`** (since 2026-12-22; they were the gear's Marketing
  group): the pill opens the viewer's first section, the Calendar, and lights on every page
  under `/admin/marketing`.
  - **Calendar** (`/admin/marketing/calendar?month=2026-12`, since 2026-12-23), where the
    pill opens: one month across the page, on Miami's clock, with **New post** and the gold
    **New campaign** by the title.
    - **Offers** are one row of chips above the days (code, discount, dates), and a small
      "HOLIDAY starts" or "HOLIDAY ends" on those two days. A press opens the offer.
    - **A day** shows its campaigns, then its social posts, each by time: three, then "+2
      more". A campaign shows its name and its time, or Draft; a post its title, its time and
      its channels' icons. The color is the state: Draft dashed, Scheduled blue (a post too,
      while Buffer has it), Sent and Published green, a planned post violet; Not sent, Overdue,
      Needs approval and Check Buffer amber, each in words.
    - **Dragging** moves a draft or a post that isn't published or in Buffer to another day; a
      draft never to one that has passed. A draft's day is only a plan: it sends nothing, and a
      draft with no date isn't on the calendar. A campaign that wasn't sent stays on the day
      it should have gone until it's sent again or deleted.
    - **A press on a day** opens everything on it, with New post and New campaign for that
      day (only New post once it has passed).
    - **A post** opens in a sheet: Title, Channels (Instagram, Facebook, TikTok, YouTube),
      Format (Photo, Carousel, Reel), Date, Time, Campaign, Visual direction, Caption with
      Generate, and Image (an upload, or Fleet photos); Mark as published, and Delete post
      in its ⋯. Its Publish row (since 2026-12-24) has Copy caption, Download image (4:5, square
      or story) and, on a phone, Share.
    - **Schedule in Buffer** is there once KOS's Buffer account is connected (rule 14.8): each
      channel's account by name, the time, the image and the caption, before one press schedules
      it. Then the sheet shows each channel's status with Check status, and the post is locked:
      it can't be marked as published either, on the sheet or in the day's dialog. A new time set
      in Buffer moves it on the calendar.
    - **Key dates** (holidays, the Miami Boat Show, the Grand Prix) are a small line on their
      day. A day's dialog also has Generate ideas.
    - On a phone the month is dots, with its days listed under it.
  - **Idea Studio** (`/admin/marketing/ideas`, since 2026-12-24; rule 14.10): New ideas on one
    side, Ideas on the other.
    - **New ideas:** Content type (Social posts or Email campaign), Brief, Channels, Theme,
      Boat, Promo code, Key date, the Brand voice with Edit, and the gold Generate ideas. Only
      the channels are needed. It stays as it was after a run.
    - **A post idea** has its photo, title, format, channels and time, Caption with Copy, and
      Visual direction; **an email idea** its day, subject line and how it starts, with Show
      email for the rest, its SMS and two social posts. What to check (a boat no longer listed,
      a code that ended) is said in amber.
    - Its button is Add to calendar or Create campaign, then View in calendar or View campaign;
      Add all to calendar plans a run's posts at once, with Undo. Save shares an idea with the
      team; Revise and Delete are in the ⋯.
    - Recent has the viewer's own last five runs, Saved the team's ideas.
    - It also starts from a day on the calendar, and from New campaign's Idea Studio tile.
  - **Campaigns** (`/admin/marketing/campaigns`): email broadcasts, under All / Drafts /
    Scheduled / Sent, each with its picture, code, status, date, recipients and rates; under
    them the welcome email (On or Off, and the way to its page) and the sender details. **New campaign**
    (`/admin/marketing/campaigns/new`, since 2026-12-23) has the templates (Holiday offer,
    New boat, Blank email, Welcome email), Idea Studio and Duplicate a past campaign. `?day=` plans it for
    that day (one that has passed is left out, and the page says
    so), `?offer=` puts that offer in it. A campaign (since 2026-12-22) saves as you type, can be duplicated whatever its status, says who sent or scheduled it, and asks
    before Cancel schedule. Its status is the stored one: the hourly sync moves a schedule
    to Sent once Resend says it went (APP-STATE 11, Marketing).
    - **A draft** (`/admin/marketing/campaigns/[id]`): Details (campaign name,
      audience and promo code in one row), Content, Schedule and Social posts, each saying
      only what's missing, the email beside them (Desktop or
      Mobile) with Send test email, and a bar at the bottom with Review and send, which goes
      to whatever is missing first. **SMS** (since 2026-12-24; rule 14.9) is a panel with only
      Add SMS until someone presses it: then the message with its length, the text as phones
      show it, how many SMS subscribers it reaches, Send test SMS (to the sender's own mobile)
      and Remove SMS. Review and send lists both, with what the texts cost.
    - **Sent:** Delivered, Open rate, Click rate and Bookings, then
      Deliverability (Bounced, Spam complaints, Unsubscribed), Details, the email as it went,
      and Duplicate. The dollars booked show only for `trip:view-economics`. Its SMS has a panel
      of its own: when it goes or went, sent, delivered and not sent, and Cancel SMS until it
      starts.
    - **Scheduled:** when it goes, to about how many, Details, the email, Cancel schedule and
      Duplicate.
    - **Welcome email** (`/admin/marketing/welcome`, since 2026-12-23): on or off, how many
      were sent and booked, who gets it and when, the offer in it, its content (every word,
      the image and the button, since 2026-12-24), and the email as people get it.
  - **Offers** (`/admin/marketing/offers`, since 2026-12-23): promo codes, off the
    charter (BUSINESS-RULES 4.4 to 4.10).
    - The list is a table under All / Active / Scheduled / Ended, each with its code,
      discount, eligibility, active dates, both counts and Copy link (`/offer/CODE`).
      **Redemptions** are the trips with it that aren't Lost or Cancelled, against the limit;
      **Bookings** are Reserved or later.
    - **New offer** (`/admin/marketing/offers/new`) has two panels, Offer details (promo code,
      offer name, discount) and Availability (dates, eligibility, usage limit, Show on
      website), beside a Summary that leads with the code and the discount, with one worked
      example of what KOS keeps (for a fixed amount, once it has a minimum charter price).
      Enter in a field presses the gold button. Once an offer is locked, its Locked terms come
      first, then one panel with what can still change. From a draft campaign (`?campaign=`) it goes
      back to that draft with the new offer in it. If KOS would lose money it says so in
      amber and takes a second press.
    - One offer (`/admin/marketing/offers/[id]`): New campaign and Edit, with
      Duplicate, Deactivate and Delete (only while no trip and no email has it) in the ⋯ and
      Activate in plain sight once it's deactivated; its figures; while it's active or scheduled,
      a Share panel (since 2026-12-24) with its link, Copy link and Download QR code (PNG or SVG);
      its redemptions, the campaigns
      with it and its specific customers, beside its terms. Once any trip has the code, or it was emailed, the
      code, the discount, the minimum charter price and the eligibility are fixed; its name, dates, limit, specific customers and
      the website switch can change.
    - It opens for roles that send campaigns or give discounts. Making and changing are
      admins' and super admins' (`trip:discount`; `ADMIN_PAGE_ACCESS.offers`, `editOffer`).
      Marketing see the offers, both counts, the terms and the campaigns, never money,
      customers or trips.
  - **Mailing list** (`/admin/marketing/mailing-list`; it was People's Mailing list
    view): everyone who gets marketing email, which since 2026-12-23 is everyone who
    gave KOS their email (rule 14.2), and everyone who unsubscribed. Its own search
    ("Search contacts", by name or email), All / Subscribed / Unsubscribed / SMS subscribers
    with their counts (an SMS tag marks who agreed to offers by text), and a list picker beside them (each with its subscribed count). The table is laid
    out as the Directory's: Contact, List, Status, Date added; on a phone, only Contact.
    - **Add contacts** is the gold button by the title (it was Import CSV): Single contact or
      Import file. The file's sheet says what it will do before anything is saved, and
      Import as (Subscribed or Unsubscribed) says which its contacts become.
    - The ⋯ at the toolbar's end has Export contacts and Sync unsubscribes. Sync is
      gone from here: the hourly job does it, and a campaign that waits for it has Sync contacts.
    - Unsubscribe, in a row's ⋯, asks first ("This can't be undone: only the contact can
      resubscribe."); Unsubscribe from SMS is its own item. No phone number shows here. A row opens the person in the Directory only for a role that opens person
      pages; Marketing's rows don't open.
  - **Blog** (`/admin/marketing/blog`), with its New post. A Scheduled post needs a publish
    date, and goes up by itself within 15 minutes of it.
- **+** opens a menu: **New trip or lead · New boat · New owner · New person**. "New blog
  post" is Marketing > Blog's New post.
- **Search** (the circle, or Cmd+K) finds:
  - trips by number, guest or **amount** (to match a Zelle deposit)
  - leads
  - people, **one hit per person**
  - owners and boats
  - the + actions
  - and, as the last row, **"Ask KOS: …"**, which opens the KOS Agent with the question.

  The KOS Agent (`/admin/assistant`, the Assistant until 2026-12-24) has no pill: it's a round
  button before Messages, an item in the account menu on a phone, and in search.

  Search asks kind by kind (`SEARCH_SCOPE_ACCESS`, `features/admin/search-access.ts`), so
  each role finds only what it may read and open: trips need every trip, leads every lead,
  guests and people the person page's permissions, owners the owner page's, boats the
  boat page's (Finance find no boats). The pages, + actions and Ask KOS it offers follow
  the role too (Ask KOS only with the KOS Agent). Marketing's sections are
  found by name (or "marketing"), labelled Marketing. Marketing's bar finds no records:
  it reads "Go to a page" and lists the Marketing pill, its sections when typed.
- **The bell** is Needs you: every group (Now, Today, This week), with Mine or Everyone
  for admins. The badge counts Now and Today, red when something is in Now. Brokers see
  only their own items. It shows only to roles that read trips (`trip:view`): Operations
  get the trip, lead and request items without the owner-pay ones (they need the
  economics and payouts); Marketing get no bell.
- **Messages**, the speech-bubble circle beside the bell, opens `/admin/messages` (3.6).
  Its corner bubble counts the guests' messages the team hasn't read, across every trip,
  live, "9+" past nine. It's a circle, not a pill: an eighth label would crowd the bar.
  Search finds it too. It shows only to roles that read every trip
  (admins, super admins, Operations, Finance), and its count isn't read for anyone else.
- **The gear** shows only to roles with a settings section, and opens their first one
  (Business rules). The rail shows each role only its sections: Finance see Business
  rules, Workspace members, Regions, Automations and Automated emails; Operations add
  Add-ons. Marketing have no settings section, so no gear.
- **The Marketing pill** shows to roles that open any of its sections (admins, super
  admins and Marketing) and opens the first one they open; its rail shows only those.

### 3.4 Admin URL map

| Old | New |
|---|---|
| `/admin` | `/admin` (Dashboard) |
| `/admin/trips` | `/admin/trips` (leads included; default lane Open) |
| `/admin/trips?view=calendar` | → `/admin/calendar` |
| `/admin/trips/new` (`?inquiryId=`) | `/admin/trips/new` (`?leadId=`; `?inquiryId=` still works; also `?customerId=`, `?boatId=&start=`) |
| `/admin/trips/[id]` | `/admin/trips/[id]` |
| `/admin/inquiries` | → `/admin/trips?lane=new` |
| `/admin/inquiries/[id]` | → `/admin/trips/leads/[id]` (a converted lead redirects on to its trip) |
| `/admin/inquiries?log=true` | → `/admin/trips/new` |
| `/admin/customers` | → `/admin/directory?role=guest` |
| `/admin/customers/[id]` | → `/admin/directory/[id]` |
| `/admin/users` | → `/admin/directory` (`?view=admin` → `/admin/settings/members`) |
| `/admin/users/[id]` | → `/admin/directory/[id]` (resolves to the person's customer id when they have one) |
| `/admin/owners` | → `/admin/directory?role=owner` |
| `/admin/owners/[id]` | → `/admin/directory/owners/[id]` (the owner face) |
| `/admin/people/**` (People, until 2026-12-21) | → `/admin/directory/**`, with the query string (a person's `?promote=` included) |
| `/admin/people?list=email` (also `/admin/directory?list=email`) | → `/admin/marketing/mailing-list`, keeping `search`, `source`, `filter`, `page` and `limit` |
| `/admin/boats` | `/admin/boats` (ops filters) |
| `/admin/boats/create` | → `/admin/boats?new=1` (a sheet) |
| `/admin/boats/[id]` | `/admin/boats/[id]` |
| `/admin/boats/[id]/edit` | → `/admin/boats/[id]` |
| `/admin/boats/[id]/calendar` | → `/admin/boats/[id]#calendar` |
| `/admin/add-ons` | → `/admin/settings/add-ons` |
| `/admin/marketing` | → the viewer's first Marketing section, the Calendar, with the query string |
| `/admin/marketing/[id]`, `/admin/marketing/contacts`, `/admin/settings/campaigns/**`, `/admin/settings/blog/**`, `/admin/blog/**` | Gone, with no redirect (2026-12-23): only KOS's own team had used them |
| `/admin/assistant` | Kept, opened from search; no pill |
| `/admin/settings` | `/admin/settings` (Business rules, the rail's first section) |
| *(new)* | `/admin/calendar`, `/admin/money?tab=collect\|pay\|commissions\|financials`, `/admin/directory/owners/[id]` (`/admin/people/owners/[id]` until 2026-12-21), `/admin/trips/leads/[id]` |
| *(new, 2026-11-07)* | `/admin/messages` (3.6) |
| *(new, 2026-12-21)* | `/admin/not-for-your-role` (3.5): where `requirePage` sends staff whose role holds none of a page's permissions |
| *(new, 2026-12-21)* | `/admin/settings/members` (3.5, Settings > Workspace members): KOS's own staff; `/admin/people?role=staff` (and `/admin/directory?role=staff`) goes there. It was Settings > Team at `/admin/settings/team` until 2026-12-22; that address was never pushed, so it has no redirect |
| *(new, 2026-12-21)* | `/admin/directory` (9.6) and the Mailing list (3.3; `/admin/marketing/mailing-list` since 2026-12-22, it was never pushed at its Settings address). Every old address redirects (307, as the other moved pages do) in one hop; `features/people/domain/old-addresses.ts` says where each goes |
| *(new, 2026-12-25)* | `/admin/settings/emails` and `/admin/settings/emails/[email]` (3.3, Settings > Automated emails) |
| `/admin/bookings/**`, `/brokers/deals/[id]` | Legacy redirects stay, for old email links. An old link opens only a trip or lead the viewer can open; anyone else's is not found |

### 3.5 Admin and super admin
The admin is one place for both. A super admin (Aidan and Luke) sees the same pages, with
the buttons only they may press: refunds, owner payouts and an owner's Zelle, a
broker's rate and Zelle and Mark paid, moving a trip or lead to or from a broker, moving
or unlinking a broker's client, Settings changes, and the staff (Settings > Workspace
members, Broker on the Access row, adding a broker, changing someone else's staff or broker login, and
deactivating or deleting a broker record). An admin sees those as words
instead: "Waiting for a super admin" on Needs you, "A super admin sends it" on To pay,
"A super admin sets broker rates." on a broker's page, "Read-only" on Settings, "Super
admin · refund $120" in Trips' Next,
"Only a super admin can move a broker's trip." on a broker's trip or lead, and a
person's Broker row with no ⋯. Who holds which statement is ARCHITECTURE section 9.

**Who opens the admin** (since 2026-12-21, BUSINESS-RULES 13.9): anyone whose role
holds the admin portal (`portal:admin`: admins, super admins, Operations, Finance and
Marketing), not the Admin label. Each page asks the permission its main door checks (`ADMIN_PAGE_ACCESS`,
`features/admin/page-access.ts`); someone in the portal whose role holds none of a
page's lands on `/admin/not-for-your-role`: "Not part of your role", "This page is for
another role. If you need it for your work, ask a super admin." and
a button back to their own first page (Back to Dashboard; Back to Marketing, which
opens on its Calendar, for Marketing). The KOS Agent also needs the money permissions (it reads KOS's figures).
Links and buttons that would only lead there, or to a refusal, aren't shown to that role
(BUSINESS-RULES 13.11).

**Settings > Workspace members** (`/admin/settings/members`; Settings > Team at
`/admin/settings/team` from 2026-12-21, renamed 2026-12-22 before it was pushed;
BUSINESS-RULES 13.13) is KOS's own staff: every login that opens the admin, each at one
access level (Super admin, Admin, Operations, Finance or Marketing; Super admin is saved
as admin and superadmin). It takes the place of People's Staff pill and Add person >
Staff (People is the Directory now), and it is not the owner portal's Team (an owner's
own people), which is unchanged and shares no code. The screens say workspace member;
the code still calls it the team (`features/team`, `team:manage`). Search finds it by
"workspace", "members", "team" or "staff".
- **Who:** admins, super admins, Operations and Finance read it (`user:list`); only a
  super admin changes anything (`team:manage`), and the doors check it
  (`inviteToTeam`, `setTeamAccess`, `withdrawTeamInvite`; Resend invite is the password
  email, Deactivate the person page's). They check `team:manage` first, so anyone else
  is told "Only a super admin can change someone's access." Marketing don't see it.
- **Every change emails the super admins** (since 2026-12-22, BUSINESS-RULES 13.14): an
  invite, a level given, changed or taken away, Broker on or off, a withdrawn invite, a
  changed sign-in email, deactivating, reactivating and deleting a staff or broker
  login (with its guest record from the guest's page too). "Access change: …" goes to
  every super admin who can sign in, and only to them, with who did it, to whom, the
  access before and after, when, and Open in admin to Workspace members; a super admin
  who stops being one because of the change isn't emailed. A changed email's old address
  gets its own copy when it was confirmed, headed "KOS Yachts" (not "KOS admin") and
  with no admin link, as it may reach a broker.
- **The page** follows the owner portal's Team panel. **Members** lists who has
  signed in, then an **Invited** list of who hasn't ("Hasn't signed in yet · invited
  {day} by {name}", from the role change that put them on, not when the login was made),
  each with its level chip (and Broker on an older login that is both); someone who takes
  trips shows "2 open trips · 1 open lead". **Deactivated** follows when anyone is. The
  list a row sits in says its status, so there's no status chip. Anyone who can't change
  it reads "Read-only" on the panel. A loading screen keeps the rail and the title. Beside them, **Access levels** shows
  each level (Super admin, Admin, Operations, Finance, Marketing: most access first, as
  the list) as its colored badge, the same chip as its members' rows, with two short
  lists under it: **Can** on the left and **Can't** on the right, a few words a line
  (Operations: Can "Trips, leads and calendar", "What guests pay and owe"…; Can't "KOS's
  cut, owner pay or commissions", "Discounts or prices under the rate card", "Pay later
  or cancel a paid trip"…). Super admin's
  Can't reads "Nothing". The panel takes the wider side of the page (7/5), so most lines
  fit on one line, and the loading screen draws the same panel. Every line is proved against the permissions by
  a unit test (`TEAM_ACCESS_LISTS`, since 2026-12-22; it replaced a paragraph per level
  and an "Opens …" line).
- **Invite member** (the gold button, or `?invite=1`; the sheet is "Invite a workspace
  member") asks first and last name, email, phone
  (optional) and "What can they open?" as one radio card per level, none picked: the
  level's badge with the same Can and Can't lists under it. The cards put Super admin
  last (Admin, Operations, Finance, Marketing, Super admin), so the level that gives
  everything isn't the first pick; Add to workspace and Manage use the same order. A new
  email gets a login at that level, the change is logged on whoever invited them, then
  the set-up email goes ("You've been added to KOS Yachts as part of the operations
  team"). If that email fails the invite stands: "Invited, but the email didn't go. Use
  Resend invite." An email that already has a KOS account asks first ("… already has a
  KOS account (name). Give it Operations access?", beside the button, which now reads
  Give access) and Give access gives it the level,
  emailing them only if they have never signed in. A broker's, a workspace member's or a
  deactivated account's email is refused with its reason ("They're already a workspace
  member.").
- **On an invited row:** Resend invite, and **Withdraw** only while the login is nothing
  but the invite (never signed in, no other role, no guest record, no owner team, no
  history): it deletes the login after a confirm, checking all that again as it deletes,
  so a sign-in or a new role in the meantime keeps the login. Anyone else loses their
  access with No admin access instead ("No longer a workspace member. They keep their KOS
  account."). Resend invite answers "Invite sent again."
- **Manage** (`?member=`, on every row but your own) opens the level cards plus **No
  admin access** ("They keep their KOS account but can't open the admin."), Save access,
  Deactivate (asks first) or Reactivate, and Open their page. On your own login (from
  your person page's Change access) only Super admin can be picked. An older login that
  is staff and a broker is told beside Save access that saving "also turns off Broker",
  and the toast says "Broker is off."
- **From a person page:** for a super admin, a login that isn't a workspace member, a
  broker or deactivated shows **Add to workspace** on its Access row, which opens the same
  cards for that login (`?grant=`, the sheet "Add to workspace"), so nobody retypes the
  email. A login that can't be added (a broker, deactivated, already a workspace member)
  gets the reason, Close and Open their page, with no button to press. Add person shows a
  super admin "Adding someone to your workspace? Invite them from Settings > Workspace
  members." Add person itself
  gives no level: its captain or crew login is made with no role, and one sent with it
  is dropped (`createUser`, since 2026-12-22).
- **Old addresses:** `/admin/people?role=staff`, `/admin/directory?role=staff` and
  `/admin/users?view=admin` go to Settings > Workspace members.

**Operations, Finance and Marketing** (since 2026-12-21, BUSINESS-RULES 13.10): staff
roles with only what their work needs, one per login, never with Admin, Super admin or
Broker. A super admin gives one in Settings > Workspace members (Invite member, or Manage
on a member), where
each is a card beside Admin and Super admin, its badge with its Can and Can't lists
("Finance": Can "Trip money and every Money tab", "The accountant's CSV", "Record
Zelle, cash and check", "Read trips, leads and the Directory", "KOS Agent and Open as
owner", Can't "Enter company income or overhead"…; "Marketing": Can "Campaigns",
"Offers (to see, not to make)", "Mailing list (guests' names, emails)", "Blog"; Admin's Can is "Everything Operations
can", then what an admin adds: "Discounts, pay later, paid cancels", "Boat rates, owner
pay, owners' teams", "See trip money, payouts, commissions" and "Campaigns, offers, mailing
list and blog"; since 2026-12-22),
and picking one unpicks the
rest. The Access row then shows the level's badge and "Workspace member"; the person's
chip and the profile rail say the same, and the set-up email says "You've been added to
KOS Yachts as part of the operations team" (finance, marketing). Operations are given
and claim trips like admins, see and write every trip's team chat, and make captains and
crew, though not on their own login, a staff or broker login, or one on an owner's team
(the person page's ⋯ shows Make a captain, Make crew and Stop only where they may,
which for admins and super admins is any login; Deactivate only with that permission).
Operations also change a trip's deposit and due date, within limits (9.3). Finance read
the team chat without a composer ("You can read these messages…") and their reading
doesn't mark it read for the team.
Finance see the Directory but add no one: it has no + for them.
On an owner page, its Team is read-only for anyone who may not change who is on it
(Operations, Finance), and its Details have no pencils for Finance; the contact email
and phone (and turning texts on) have none for Operations while nobody is in the
owner's Owner role, as they decide who gets the pay. New owner (the + menu, Add person,
the New boat form's owner picker) shows the Zelle only to roles that see how owners are
paid, and the contact email, phone and invite only to admins and super admins; for
anyone else a line says an admin adds them. Set owner on a boat page moves the boat to
another owner, so its pencil shows only to admins and super admins (owner:move-boats,
since 2026-12-21: Operations never move a boat, whatever its trips carry; they pick a
new boat's owner when they add it). Operations don't get Delete boat in a
boat's ⋯. Finance get no New trip anywhere (Trips, the Calendar's cells and Find a free
boat, a guest's page) and a lead's Build the trip reads "KOS team · build the trip".

**Team alert emails carry no amounts** (since 2026-12-21, BUSINESS-RULES 13.8): a
payment, a refund, a dispute, an owner's payout problem or a new net rate is named,
never priced, and the email ends "Open the trip to see the figures." (or the lead, the
boat, the owner's page). Who gets them is unchanged, but an owner's payouts and net rates
go to the trip's assignee only when their role sees them (`alertTeam`'s `ALERT_NEEDS`):
an Operations assignee doesn't hear them, the team alert address does.

**`/admin/directory/[id]`** takes a customer, user or broker id and redirects to one canonical
person: the customer id when there is one, otherwise the user id, otherwise the broker
id. **Owner records have their own path**, `/admin/directory/owners/[id]`, inside the same
family. So an owner has one home, and no URL has to guess which table an id belongs to.

### 3.6 Messages on a trip (2026-11-07)
Each trip has one conversation: its guest on one side, the KOS team on the other. The
team is the staff who see every trip (admins, super admins, Operations and Finance),
plus the broker the trip is assigned to (their client's trip). Owners, captains and crew aren't in it. The trip's key updates post into
the same thread. Plain text only: no attachments, no editing or deleting, no typing
indicators. Live with Neon Realtime where the branch has it (ARCHITECTURE 7.1);
elsewhere an open thread or list reads its messages again every 8 seconds (only those,
not the rest of the page) and after each send, and the unread counts every minute.
- **The trip page's Messages** (9.3), at the top of the left column (under the price
  editor while it's open, above Trip details), `#messages`: the thread, oldest at the
  top, with each day named in the middle ("Today", "Yesterday", "Wed, Nov 4"). The team's
  messages sit on the right in a gold-tinted bubble; the guest's on the left in a grey one
  with their initials by the last. One writer's messages in a row, under 10 minutes apart,
  share one meta line above them (the writer's first name for the guest or a teammate,
  then the time). The updates are centred grey text with their time. A gold "New" sits
  before the first message that was unread when it opened. A sent message shows at once,
  faded and "Sending…", until it's saved. Under it the composer box, "Write to {guest
  first name}…", with the round gold Send inside; Enter sends, Shift+Enter is a new line.
  Empty: "No messages yet. No messages with {guest} yet." The panel's corner says "Awaiting reply" while the guest's
  message is the newest (an update after it, a payment say, isn't an answer), live as
  lines arrive, beside Open in Messages. The team can write first on any trip, even
  before the guest has a login: the email they get signs them in by code and lands them
  on the messages.
- **`/admin/messages`:** every trip a guest or the team has written on, newest first (the
  newest 100; older ones stay on their trips' pages), in one panel of panes: the list,
  the thread and from 1280px the trip. Tabs narrow the list, each with its count: All,
  Awaiting reply (the guest's message is the newest, updates aside) and Unread. A row is
  the boat's photo, the guest and when the last line came ("2:14 PM" today, "Wed, Nov 5"
  before), the last line ("Team: " when the team wrote it; ink while any is unread),
  "{boat} · Thu, Nov 12" with how many of the guest's messages the team hasn't read, then
  the trip's stage and "Awaiting reply". A trip with only updates isn't listed. Empty: "No
  messages yet. A guest's messages show here. Write to one from their trip's page."; a
  tab with nothing in it: "Nothing awaiting a reply." or "You're all caught up." Until a
  row is picked the middle says "Select a conversation". A row opens
  `/admin/messages/[tripId]`: the thread's header names the guest over "{boat} · Thu, Nov
  12, 6:00 AM", and from 1280px a column holds the trip (its photo, boat, the gold Open
  trip, then guest, status, date, time and number); below 1280px a Trip chip opens it in
  a sheet. A phone shows the list, then the thread alone with a back button. The list
  never opens a conversation by itself: the team shares one read mark.
- **The guest** reads and writes in `/profile/messages`. On a computer it fills the
  screen under the site's header as flat panes: their trips' conversations on the left
  under All and Unread tabs (the boat's photo, the boat, the last line, "You: " when they
  wrote it, the trip's day and an unread count), the open thread (their own messages on
  the right in a light blue-grey bubble, the team's on the left in grey as "Ada · KOS
  Yachts", never a full name, after a line asking them to keep messages and payments on
  KOS Yachts), and from 1280px the trip's details: photo, boat, Pay (while there's
  something to pay) and View trip, then status, date, time, duration, captain, guests and
  number, and the price. It opens the newest. The thread's header is the boat and when,
  its time zone named ("Thu, Nov 12, 6:00–10:00 AM EST"); below 1280px its Details chip
  opens the trip's details in a sheet. On a phone it's the
  list, and a thread fills the screen with a back button. Empty: "No messages yet. Each
  trip has its own conversation with the KOS Yachts team. Open a trip to ask anything
  about it." with Go to My trips. Their trip's page
  (`/profile/trips/[id]`) has a Messages card, `#messages`: the newest message from
  either side and when, how many are new, and Open messages; with none yet, "Questions
  about this trip? Message the KOS Yachts team." and Message the team. While an Instant
  Book trip is still in checkout the card isn't there, and Contact us stands in. The
  avatar and its menu's Messages, and Messages in the profile rail, carry their unread
  count inside the profile. `/profile/messages/[tripId]` is the emails' link: that
  conversation beside the list, through sign-in when they aren't signed in; a trip that
  isn't theirs (or not yet) goes to the trip's page.
- **Updates** the guest reads, posted by the trip's own changes: "Quote sent: $1,039.90",
  "New price: $1,200.00" (once quoted), "Payment received: $519.95", "Payment removed:
  $519.95 (recorded by mistake)" (an admin's correction), "Booking confirmed", "New time:
  Sat, Nov 14 · 10:00 AM–2:00 PM EST" (on the trip's clock), "New boat: Kismet", "Your
  captain: Dan", "Trip cancelled". Nothing internal: notes, owner pay, costs, commission,
  holds and owners' answers never post. Nor does a change the team chose not to tell the
  guest about: a cancel, or a booked trip's new price, with "Tell the guest" unticked
  posts nothing, so no email follows either.
- **Whose clock.** When a line was written, "Today" and "Yesterday" included, is on the
  team's clock for the team, wherever the boat is, and on the trip's for the guest.
- **Unread.** The guest has their own read mark. The team shares one: any admin or the
  trip's broker opening the thread or answering it clears it for the whole team, so
  admins don't each carry every trip's count. A line is unread for a side when the other
  side posted it after the side's mark. Updates count for the guest, never for the team.
- **Emails.** When a line has waited 10 minutes unread, its side is emailed, at most once
  an hour per trip: the guest "You have a new message about your trip KOS-1005" with
  Read the message; the team "New message about KOS-1005", to the trip's assignee (an
  admin, or the broker), else the team alert address. No texts yet.

---

## 4. Owner portal

### 4.1 Tabs
The glass header, as today:
- logo, "Owner portal" and the owner's name
- **tabs on top: Overview · My boats · Charters · Earnings** (Earnings is for the Owner
  role only)
- an account menu with Team, Notifications, Contact details, the account switcher and
  **Exit**

Team leaves the tab row (it's rarely used).

| Tab | What it holds | What changed |
|---|---|---|
| **Overview** `/owner` | <ol><li>**Waiting on you:** request cards with **Yes, I can** and **Can't do it**, shown only when there are any</li><li>**Coming up:** the next charter featured, then 3 rows; every row opens</li><li>**Needs attention:** problems only (no payout method, payout failed, insurance ending, a rate with no net, a calendar that stopped syncing)</li><li>**4-week outlook:** boats × 28 days, now counting blocks and holds; tap a day to block it</li></ol> | <ul><li>**No money stats.** Earned, Owed, Paid and Booked ahead live only on Earnings.</li><li>The only money is on a request card: "You'd earn $2,400" (Owner role), because you need it to decide, and the trip price (A2).</li><li>Per-boat money leaves the boat rows.</li></ul> |
| **My boats** `/owner/boats`, `/owner/boats/[id]` | Boat cards. The boat page has tabs (4.2). | <ul><li>**Owners of KOS-managed boats can now edit details, photos and insurance** (rule 3.4). Changes go live, the assigned staff member gets a notice on the boat's timeline, and there's no review queue.</li><li>"Request a change → /contact" is removed.</li><li>The cream listing flow is used only for a brand-new boat.</li></ul> |
| **Charters** `/owner/charters`, `/owner/charters/[tripBoatId]` (new) | Pills: **Requests · Upcoming · Past · Cancelled**. Every row opens a charter page. | <ul><li>New: Requests (asks waiting on this owner)</li><li>New: the charter page: dock or pickup, time, guests, occasion, captain, earnings and how they're worked out</li></ul> |
| **Earnings** `/owner/earnings` (Owner role) | <ul><li>"How you're paid", at the top until it's set up</li><li>Next payout, Paid this year, Booked ahead</li><li>Chart, by boat, and a statement by month</li></ul> | <ul><li>**One set of payout words** (8.7)</li><li>Help sits in a visible line under each state, not in `title` tooltips (they don't show on phones)</li></ul> |
| **Answer link** `/o/[token]` (new, no login) | The charter page in answer mode | It's what every request text and email opens |

### 4.2 The owner's boat page
`/owner/boats/[id]`, over the boat photo, with tabs:
- **Calendar**
  - A month grid: trips gold, holds dashed, blocks hatched, imports outlined. Nothing
    "looks open" by mistake.
  - Tap or drag days to open the block sheet (Using it, Maintenance, Blocked).
  - **Connect a calendar:** paste a Boatsetter or GetMyBoat iCal link. This moves from
    admin-only to owners.
- **Rates** (Owner role)
  - Net per length, row editing (works today). "Ask me before each booking" was here
    until 2026-11-10: every booking asks the owner now (7.1).
- **Listing**
  - Photos, description, specs, features and insurance, in glass row editing.
  - This works on every boat they own, KOS-managed ones included.

### 4.3 Who sees what
- **Owner role:** everything, including pay, rates and Team.
- **Managers:** Overview, My boats (Calendar and Listing) and Charters.
  - They **can answer requests**.
  - **No payouts or earnings** (the role's label): no owner pay anywhere, request cards
    and texts included, no Earnings tab, no nets.
- **The contact email** (no login) gets every request, and once someone has joined it
  gets them like a Manager, with no pay (since 2026-11-09, 7.3). So does the text to the
  contact phone.
- **The guest** (since 2026-11-09, Luke's A2): Owners and Managers see the guest's name,
  email and phone and the price KOS charged (the trip's total, every line) on the charter
  page, the request cards and the request emails. The charter list and the boat's
  calendar name the guest; the charter page has the rest.
  - Only on charters the owner is part of: asked or answered, or booked (and maybe
    cancelled since) (`ownerOnCharter`). A quote on their boat they haven't been asked
    about shows the guest's first name only, and the calendar never names the guest of a
    charter that was the boat's earlier owner's.
  - **The answer link** works without signing in and can be forwarded, so it shows the
    guest's first name only, and points to the owner portal for the email, phone and
    price. Texts keep to the boat, the time and the party.

### 4.4 Owner URL map

| Old | New |
|---|---|
| `/owner` | Unchanged |
| `/owner/boats`, `/owner/boats/[id]` | Unchanged URLs; boat page gains tabs (`?tab=calendar\|rates\|listing`) |
| `/owner/charters` | Unchanged; gains the Requests pill |
| *(new)* | `/owner/charters/[tripBoatId]` |
| `/owner/earnings` | Unchanged |
| `/owner/team` | Unchanged URL, reached from the account menu |
| *(new)* | `/o/[token]` (answer link, no login) |
| `/owner-invite/[token]` | In the glass theme, with no eyebrow label. Since 2026-11-09 (Batch 6) it offers every way in: a code to the invited email (the default), Google, a code by text, a new password, or a password sign-in with Forgot password. A new password and the emailed code use the invited email, shown partly hidden ("j•••@gmail.com"); it never reaches the browser. Each way in comes back through `/after-sign-in` to the invite with `?join=1`, which joins straight away. Signed in as someone else: "You're signed in as …" and **Not you? Sign out**, which stays on the invite. Forgot password's link comes back to the invite too. |
| `/list-your-boat/[id]/[step]` | Brand-new boats only. Editing a live boat → `/owner/boats/[id]?tab=listing` |

---

## 5. Broker portal

### 5.1 What's in it
Four pills: **Trips · Clients · Calendar · Earnings**, plus search (their own trips and
leads), **+ New trip or lead**, a bell with their own to-dos, and **Messages** (the
speech-bubble circle, since 2026-11-07). Clients shows only for a broker who adds
clients: an admin who opens `/brokers` sees three.

| Item | What it is |
|---|---|
| **Trips** `/brokers` | <ul><li>The same list as admin Trips, leads included</li><li>Only the leads and trips assigned to them, which are their clients': no pool, no Claim, no Mine · Unassigned · All pills and no Assigned column (2026-11-03)</li><li>No KOS keeps column</li><li>The Next column's steps that are the team's read "KOS team · {verb}"</li></ul> |
| **Clients** `/brokers/clients` | <ul><li>Their clients by name (2026-11-05): the email and phone, each copying on click; how many trips they have with the broker; the next trip, or else the latest, with its number (it opens the trip), stage, day and boat; and **Paid** in the Trips list's words (Unpaid, Deposit, Paid, Overdue, Refunded). Never commission.</li><li>On a phone each client is a card.</li><li>The gold **+** (New client) opens **Add client**: Name, and Email and Phone when known. An email or phone that's anyone else's is refused: "Already a KOS guest. Ask the team." One that's already theirs reads "Already your client." Either way the client's row lights up and scrolls into view.</li><li>Empty: "No clients yet", with how to add one</li></ul> |
| **Calendar** `/brokers/calendar` | <ul><li>The same grid and Find a free boat, read-only (no blocking)</li><li>Their own trips, and those trips' holds, carry the guest and open. Everything else is "Busy" with its hours (9.5).</li></ul> |
| **Trip page** | <ul><li>The same page. The money card shows the guest half and payments, then one line: **"Your commission $97.62 · estimate until the trip is done"**</li><li>No owner pay, no margin, no costs</li><li>Until it's booked (Requested or Quoted), the broker changes its details, boats and price (at the rate card or above; a new length is priced from its rate as it's saved) and adds notes; once booked, no pencils. The quote, the pay link and Email or Text to the guest go at any stage.</li><li>The team's, so not shown (2026-11-03): Record payment, Captain and Crew, Discount, and in ⋯ Mark lost, No-show, Reopen, Pay later and Cancel</li><li>The owner line shows the answer state ("Asked 40 min ago · answer by 6:00 PM") and "The KOS team confirms with the owner."; **Ask again** and **Answer for the owner** are the team's (`trip:confirm`)</li><li>**Owner contacts:** brokers see no owner's name or phone, so they can't go around KOS (2026-11-03).</li><li>**The timeline** has no team alerts, only their own commission's lines, and another broker who had the trip reads "another broker" (2026-11-05)</li><li>**A clash names no other trip** (2026-12-20): when a change runs into another trip (the boat or the captain is busy), the broker reads that it's busy or "on another trip", never the other trip's KOS number; an owner's imported calendar reads "Another calendar has … booked", never the event's title. The same goes for the trip's timeline: a captain's flag reads "on another trip" and an imported clash "has an event" (`features/trips/domain/hide-trip-refs.ts`)</li></ul> |
| **Lead page** | <ul><li>The admin's lead face for their own leads: Reply, Build the trip, Close</li><li>A lead whose guest a super admin has since moved or unlinked can still be read and answered, but not built: "This guest isn't your client any more. Ask the team."</li><li>A lead that became a trip they can't open reads only, names no trip, and says "This lead became a trip the KOS team handles now."</li></ul> |
| **New trip or lead** | <ul><li>The admin's composer, without Discount, Code, Assigned to (it's theirs) or "I already have the owner's OK"; an Ask boat reads "The owner is asked first."</li><li>The guest box finds only their own clients ("Pick a client"). A new guest typed in becomes their client. Another guest's email or phone is refused at save, shown at the guest box: "Already a KOS guest. Ask the team."</li><li>A charter typed under the boat's rate, or for a length with no rate, is a hard warning in the price panel</li><li>The source list has no Boatsetter, GetMyBoat or Bach (no service fee: the team's), unless the lead came in by it</li><li>Saving alerts the team, never the broker</li></ul> |
| **Messages** `/brokers/messages` (2026-11-07) | <ul><li>The admin's Messages (3.6) for the trips assigned to them: their clients' conversations, newest first, with what the team hasn't read. The circle beside the bell carries that count.</li><li>Each opens `/brokers/messages/[tripId]`, the same conversation page as the admin's.</li><li>The read mark is the team's: an admin reading a thread clears it for the broker too, and the other way round.</li><li>**Never another broker's:** a trip a super admin moves to them shows the guest's messages, the admins' and the updates, but not what the broker before them wrote. It's listed only once someone they can see has written on it, and its row's last line and time are the newest they can see.</li></ul> |
| **Earnings** `/brokers/earnings` | <ul><li>Owed to you, Paid this year</li><li>One row per trip: Estimate → Owed → Paid. A row opens its trip while the trip is assigned to them.</li><li>Your rate, paid by Zelle: "Paid by Zelle to (305) 555-0142" once a super admin has set their Zelle on their page (brokers don't enter it themselves; since 2026-11-06), else "Paid by Zelle". No rate yet reads "Not set", and a team or admin's record reads "None" (the team doesn't earn)</li><li>The first screen behind `commission:view-own`</li></ul> |

### 5.2 Broker URL map

| Old | New |
|---|---|
| `/brokers` (My trips) | `/brokers` (Trips, leads included) |
| `/brokers/inquiries` | → `/brokers?lane=new` |
| `/brokers/inquiries/[id]` | → `/brokers/trips/leads/[id]` |
| `/brokers/trips/new`, `/brokers/trips/[id]` | Unchanged |
| *(new)* | `/brokers/calendar`, `/brokers/clients`, `/brokers/earnings` |
| *(new, 2026-11-07)* | `/brokers/messages` (5.1) |
| `/brokers/deals/[id]` | Legacy redirect stays: only to the broker's own trip or lead (a trip of someone else's, or one of its boats, is not found) |

---

## 6. The flows, before and after

Clicks are clicks or taps, not keystrokes. "Before" is the `dev` branch today, as
traced in the admin audit.

### 6.1 Staff jobs

| Job | Before | After | Clicks |
|---|---|---|---|
| **a. A new lead comes in** | <ul><li>Web and marketplace leads: automatic, but split across Inquiries and Trips > Requested</li><li>Phone: + → Log an inquiry → how → message → region → "Owner" → Save; or + → New trip, which skips the lead and loses conversion tracking</li></ul> | <ul><li>Every lead lands in **Trips > New** and on Today, with a reply timer from minute 0</li><li>A broker's client's lead goes to their broker. A marketplace lead is assigned to the admin who last worked that customer.</li><li>Phone: + → New trip or lead → guest (type to find or create) → date and guests → **Save lead**, or **Build the trip** to go on to the boat</li><li>A trip with no lead counts as a lead converted on first contact, so reporting loses nothing</li></ul> | Phone: 7 → **5**, one door |
| **b. Answer it** | Inquiries → row → Claim → reply in Gmail or by phone → back → Log a reply → how → text → Save | <ul><li>Today → **Reply** (opens the lead with the reply box focused) → type → **Send**</li><li>Sends by email, or text if the guest agreed. Sending claims the lead, marks it Replied, sets `first_replied_at`, stops the 20-hour alert and logs it.</li></ul> | 7 + another app → **3** |
| **c. Build and send a quote** | <ul><li>About 14 composer clicks, with the boat picked blind; a clash shows only after you pick</li><li>Owner pay typed by hand, no margin shown</li><li>Then about 9 more to find the owner's phone and call</li></ul> | <ul><li>Lead → **Build the trip** (date and guests filled in) → pick from **Free boats** (only boats free and big enough, with price and KOS keeps) → length chip → add-on (if any) → **Ask Bayview and send**</li><li>The owner's yes sends the quote by itself</li><li>A second boat: Add a boat → pick (2 more)</li></ul> | About 23 → **6** |
| **d. The guest pays the deposit** | 0. "Paid, but the dates were taken" is fixed by hand. | 0. Dates taken becomes a Needs you row with **Move or refund**. The hold while the owner decides (7.5) makes this rare. | 0 → 0 |
| **e. Confirm with the owner** | Boats → Owners → search → owner → copy phone → back → trip → Record the owner's OK → note → Record, plus the call | <ul><li>**0 for staff.** The app asks by text and email; the owner taps twice.</li><li>Stuck: Needs you row → **Call** (phone shown) → **Answer for Bayview** → Yes · By phone → Save</li></ul> | About 11 + a call → **0** (3 when stuck) |
| **f. Confirm the booking** | Automatic, but a dead end: an OK and a captain recorded before payment never confirm | Automatic every time: `reserveIfPaid` also runs `confirmIfReady` | Dead end → **0** |
| **g. Collect the balance** | Reminders are automatic. To nudge: Copy the guest's trip link → open email → paste → send | Reminders as built, or the header's gold **Send Maria the balance link**, or the Needs you row | 3 + another app → **1** |
| **h. Record a Zelle payment** | Cmd+K → type → trip → Record payment → amount chip → reference → Record | Money → To collect → **Record payment** (Zelle, today and the balance filled in) → reference → **Record**. Or search the amount. | 7 → **3** |
| **i. Assign a captain** | Assign → all 24 captains → pick → maybe refused after picking. The captain isn't told. | Needs you "No captain" row, or the header button → **Assign a captain** → free, licensed captains first; busy ones greyed with the reason → pick. The captain is emailed (and texted) the trip sheet. | 3+ → **2** |
| **j. Change a trip** | Edit trip → change → Done. The owner and captain are never told. | Edit trip → change → Done. The owner is **asked again** when the time, length, boat or owner pay moved; the guest gets the new-time notice; the captain is told. | 3 → 3, with 3 messages now automatic |
| **j. Cancel with a refund** | ⋯ → Cancel → form; then per payment ⋯ → Refund → amount → why → "Lowers the price by" → note → Refund; then Economics → Use $X per boat | ⋯ → **Cancel and refund** → reason chip → **Cancel trip**. One dialog: the refund is filled in with everything paid and split across payments for you (card refunds go through Stripe; a Zelle refund lands in Money > To pay); the owner's share is filled in with the suggestion; "Tell the guest" and "Tell the owner" are on. | About 15 across 3 panels → **4** |
| **k. See what KOS makes** | Admins scroll to Economics. Commission is never shown. | The money card at the top of the right rail; a KOS keeps column on Trips; Money → Financials | 2 + scroll → **0** |
| **l. What an owner is owed or was paid** | Boats → Owners → owner → Payouts. Nothing on the trip. | <ul><li>On the trip: "Owner gets $2,400 · direct deposit · releases Sun Nov 8"</li><li>All owners: Money → To pay</li><li>One owner: the owner's name on the trip → the owner face</li></ul> | 4 → **0** (1 across owners) |
| **m. Add a boat and its rates** | Long create form → edit page with 3 separate saves → another page for the calendar | + → **New boat** sheet (name, owner (required), region, category, guests, first rate's net) → Create. You land on the boat page with a "To go live" checklist. Each rate is a row: tap → net → Save; the guest price fills in from the margin. | 15+ over 3 pages → **6**, then 2–3 per row |
| **n. Invite an owner** | Boats → Owners → New owner → form → Save → Move boats here → pick → Team → invite → role → Send | Boat page → Owner row → **Change** → New owner (name, email, phone, how they're paid (optional since 2026-11-09), **Send invite**, on once an email is typed) → Save. One save moves the boat, suggests and sets the nets, and sends the invite. | About 12 → **5** |

### 6.2 The owner's jobs

| Job | Before | After |
|---|---|---|
| Answer a request | Not possible: staff phone them | Tap the link → **Yes, I can** (**2 taps**). Or Overview → Yes (1). |
| See what's coming up | 0, but rows don't open | 0, and each row opens the charter page (dock, time, guests, occasion, captain) |
| Block dates | Boat → Block dates → kind → from → to → Save (about 5). The calendar is read-only and hides holds. | Boat → tap or drag days → kind → **Block** (**3**). Holds and imports show. |
| Change a rate | 3 | 3 (unchanged; it works) |
| Edit details or photos (KOS-managed boat) | Impossible: "Request a change" → /contact | Boat → Listing → row → Save (**3**). Staff get a notice. |
| Connect a Boatsetter calendar | Admin only | Boat → Calendar → Connect a calendar → paste → Save (**3**) |
| See earnings | 1, with different words for the same state | 1, one set of words, and each charter shows how its pay was worked out |
| Set up payouts | Earnings → scroll → set up; never prompted | Overview "Set up payouts" row (**1**), then Stripe |
| Invite a manager | Team tab → invite → send (3) | Account menu → Team → invite (3) |

### 6.3 The broker's jobs

| Job | Before | After |
|---|---|---|
| Add a client | Not possible | Clients → **+** → name, email, phone → **Add** |
| Build and send a quote | Claim a lead first, then the composer | Trips → **+** → guest → day → pick a boat → **Send the quote** (their clients' leads come to them; there's nothing to claim) |
| Get the owner's OK | Find the owner's phone outside the app | 0: the app asks, and the KOS team follows up when it's stuck |
| See their commission | Not possible | Earnings (1), or the one line on the trip's money card (0) |

---

## 7. Owner confirmation, end to end

**The rule in one sentence (since 2026-11-10, Luke's B21, B22, B33 and B36):** every
booking asks the owner, the guest may pay the deposit before they answer, and the trip
is Confirmed only once the owner's OK is in (and a captain).

- This is "pay first" (model B in the rules audit) for every boat. Instant Book just
  means the guest pays when they book. A no after the guest paid keeps the trip booked:
  staff offer another boat, or a super admin refunds (7.11).
- Nothing is recorded on its own: there's no "pre-approved" setting (0098 dropped it),
  and KOS fleet boats wait on staff's call too.
- No card holds. No new hold kind: the existing `QUOTE_HOLD` holds the date.

### 7.1 Which boats ask

| Boat | Asked? | How the OK is recorded |
|---|---|---|
| **An owner's boat**, Instant Book included | On every trip (7.2) | By the owner (link or portal), or by staff for them (phone or text) |
| **KOS fleet** | Never by link: its real owner isn't set up on KOS yet. The owner line reads "Owner not set up: call them and record their OK". | By staff, after a call (phone or text) |

- Until 2026-11-10 each boat was Ask or Pre-approved (`boat.owner_approval`, 0091), and
  KOS fleet and pre-approved boats got an `AUTO` OK when the trip was Reserved. 0098
  dropped the setting. Two trial trips (KOS-1006, KOS-1007, KOS fleet) keep their `AUTO`
  OK as history; their owner line reads "OK recorded automatically".

### 7.2 When the owner is asked
1. **A website Request to book** on an owner's boat: at once, even before their pay is
   set (Luke's B33). The ask leaves out "You'd earn" until it is.
   - The request is already priced from rates (built).
   - With no net, staff set the owner pay too (a Needs you row, "Set owner pay for
     Kismet") before the quote can go.
2. **A staff trip:** when staff press **Ask {owner} and send**, the quote goes to the
   guest now and the owner is asked with it (since 2026-11-10; it used to wait for the
   yes).
   - If staff already have the OK from a call, they tick **"I already have the owner's
     OK"**, pick By phone or By text, and add a note if they like. The button becomes
     **Send the quote**. This covers a KOS fleet boat too.
3. **After the guest pays:** every owner's boat that hasn't answered is asked (no ask
   running and no no). The ask says "The guest has paid. KOS Yachts confirms the
   booking once you say yes."
4. **A booked trip changes** time, length, boat or owner pay.
   - The OK is cleared. Time and boat already clear it (`update-trip-details.ts:204`,
     `swap-trip-boat.ts:122`); length and owner pay are new.
   - The owner is asked again with "Changed: was Sat 10 AM–2 PM, now Sat 1–5 PM".
   - The trip stays Reserved. The guest isn't touched.
5. **Staff press Ask again** on the trip: a fresh link; the old one stops working.

### 7.3 How they're asked
- **An email**, plus **a text** if the owner account agreed to texts
  (`owner_account.sms_consent_at`) and hasn't replied STOP (`sms_opted_out_at`).
- **To whom:** the account's Owner and Manager members, and its contact email too
  (since 2026-11-09, Luke's A11: everyone gets every request). The contact email sees
  the pay only while nobody has joined; after that it reads like a Manager's, with no
  pay. An address that is also a member's gets one email, as the member. The text goes
  to the contact phone, and follows the contact email's rule: the pay only while nobody
  has joined.
- **The email** lists the charter: the boat, when, guests, occasion, where, then the
  guest's name, email and phone and the trip price (A2, for Owners and Managers alike),
  and "You earn" for those who see the pay.
- **The text:**
  > KOS Yachts: can Kismet do Sat Nov 28, 11 AM–3 PM EST, 8 guests (anniversary)? You'd
  > earn $2,400. Not booked yet. Answer by Fri 2:15 PM EST: kosyachts.com/o/x7Kq…

  Managers get the same text without the pay. No guest details in a text.
- **The link** opens `/o/[token]`, the charter page in answer mode, with no login.
  - The token is an HMAC over (trip boat id, `owner_asked_at`). Asking again changes
    `owner_asked_at`, so old links die. No token table.
  - It works until the trip starts, so a late yes is possible (7.8).
- **The same request** sits in the portal: Overview > Waiting on you, and Charters >
  Requests.
- **Text consent** is recorded three ways:
  - the "Text me future requests" box on the answer page
  - the owner's Notifications setting
  - staff ticking "Agreed to texts" on the owner face after a call (with the date)

  Until then, asks go by email only. Rule 14.1 covers guests, so owners need their own.

### 7.4 The deadline and the reminder
The window shrinks as the trip gets closer. The base is a setting Luke can change
(`app_setting.owner_answer_hours`, default 24). The shorter tiers are code rules.

| Trip starts in | Owner has | Reminder (email and text) |
|---|---|---|
| More than 7 days | 24 hours (the setting) | At 12 hours |
| 2 to 7 days | 8 hours | At 4 hours |
| Under 48 hours | 2 hours | At 1 hour |

- **The cap:** the deadline is never later than 3 hours before the start.
- **Quiet hours:** texts go only from 8 AM to 9 PM, boat-local time. Email goes at once.
  - An ask made in quiet hours sends the email at once and the text at 8 AM, and its
    window starts at 8 AM.
- **Short notice overrides quiet hours.** If starting the window at 8 AM would push the
  deadline past the cap, the ask is urgent:
  - the email and the text go at once, quiet hours or not
  - the deadline is the cap
  - the assigned person and the admins get a bell row and an alert at once, with the
    owner's phone: "Short notice: call Bayview, trip at 10 AM"

  *Example:* a request at 10 PM for a 10 AM trip tomorrow. Email and text go at 10 PM,
  staff are alerted at 10 PM, and the deadline is 7 AM.
- **Under 3 hours to the start,** nothing is sent by link. Staff get a row: "Call Bayview
  now". The boat's advance notice (rule 3.6) normally stops this from happening.

### 7.5 The date is held while the owner decides
- A `QUOTE_HOLD` on the Requested trip boat, expiring at the deadline **plus 2 hours**
  (time for staff to call). The database guard means nobody else can sell that slot.
- `busy_time`'s checks already allow a `QUOTE_HOLD` on any trip boat. Only app logic
  changes:
  - The ask creates the hold.
  - On a yes, the hold becomes the normal quote hold (48 hours from the yes, never past
    the start).
  - The sweeper, on a Requested trip's hold, logs "No answer from Bayview; date
    released" instead of "quote hold expired".
  - `lose-expired` is unchanged: a Requested trip with nothing paid is Lost once its
    start passes.

### 7.6 On a yes
1. The yes is recorded: `owner_confirmed_at`, `owner_answered_via` (`LINK`, `PORTAL`,
   `PHONE` or `TEXT`), and who answered.
2. On a website request still Requested, the trip moves Requested → Quoted, and the
   quote hold starts.
3. **The guest gets the trip link** by email (and text if they agreed), and can pay. A
   staff trip's quote went with the ask already.
4. The timeline reads: "Owner · Bayview said yes by link" and "Auto · Quote sent to
   Maria by email".
5. The owner's charter shows "You said yes · waiting on the guest to pay". If the quote
   hold runs out unpaid, the owner gets `owner.date_released` (email only).
6. Once the guest has paid, every boat's OK is in and a captain is assigned, the trip
   is **Confirmed** (built). On a booked trip the owner's charter shows "You said yes ·
   KOS confirms the booking". The 48-hour "not confirmed" alert flags a missing OK or
   captain.

### 7.7 On a no
1. The owner picks a reason: **Booked elsewhere · Using it myself · Maintenance · Not at
   this price · Other**.
2. For the first three, **"Block these dates on my calendar"** is ticked by default. It
   adds a `BLOCK`, `OWNER_USE` or `MAINTENANCE` row for that slot, so the boat isn't
   offered again. The owner can untick it.
3. The hold is released.
4. The assigned person gets an email and a red Needs you row: **"Bayview can't do
   KOS-1055 · Sat Nov 28 · Booked elsewhere"**, with:
   - **Offer another boat:** Free boats for the same slot and group. Picking one asks
     that boat's owner.
   - **Mark lost** (reason: date not available).
   - For "Not at this price" (admins): **Change owner pay and ask again**.
5. **The guest, on a website request,** gets `guest.request_declined`: "Kismet can't make
   it on Nov 28. Our team is finding you options and will be in touch today." Staff-built
   trips send the guest nothing automatically; staff are already talking to them.
6. If nobody acts within 4 working hours, the row goes to all admins.

### 7.8 On no answer
1. The reminder goes at the halfway point.
2. At the deadline the timeline logs "No answer from Bayview". The assigned person and
   the admins get a red row: **"Bayview didn't answer · KOS-1055 · Sat Nov 28"**, with:
   - **Call** (the phone, for admins)
   - **Answer for Bayview**
   - **Ask again**
   - **Offer another boat**
3. The hold stays 2 more hours, then the sweeper releases it. Nothing is cancelled: KOS
   is a concierge, and finding another boat is the job.
4. **A late yes** through the link tries to take the date again.
   - Still free: it goes through as a normal yes.
   - Taken: the page says "That date was taken in the meantime. KOS will be in touch",
     and staff are alerted.

### 7.9 What the guest sees meanwhile
- **Website request:**
  - The `guest.request_received` email says: "We're checking with the boat. You'll hear
    by Fri 6:00 PM EST."
  - Their trip page shows the price they already saw; the link to pay comes with the
    owner's yes, or sooner from staff.
- **Staff-built trip:** the quote goes out with the ask, and the guest may pay before
  the owner answers.
- **Paid, not confirmed yet:** the receipt says we're confirming the date with the boat,
  and the trip page reads "Your date is reserved: we're confirming it with the boat".
- **A boat whose owner said no** can't be paid for before anything is paid: "The boat
  can't make this date. We're finding you options."

### 7.10 What staff see meanwhile
- **Trips list:** the Next column shows **"Owner · 18h left"**. The Waiting on filter has
  Us, Owner and Guest.
- **Trip page:** the owner line says "Asked by text and email 40 min ago · answer by
  6:00 PM" (the team's clock), with **Ask again** and **Answer for Bayview**.
- **Today:** the hero chip "Waiting on owners 2". **Nothing in Needs you or the bell
  while the clock runs.** The bell flags only no-answers, declines, short-notice asks and
  failed sends.
- **Timeline:** every ask, reminder and answer is a line marked **Auto** or **Owner**.

### 7.11 After payment
- **Every owner's boat that hasn't answered is asked** (Instant Book included), unless
  an ask is still running or they said no. Nothing is recorded on its own.
- **A KOS fleet boat** waits on staff: once the trip is booked, Needs you shows "Call
  Kismet's owner" with **Record their OK**.
- **A "Can't do it" after payment** becomes an urgent row for admins: "Bayview can't do
  KOS-1042 · paid $1,669.04", with **Offer another boat**; a super admin refunds when
  that's the way. The trip never cancels itself (rule 9.2), and keeps its dates (no
  block is offered).
- **Owners are told:** `owner.new_booking` when a guest pays: "Booked" for a charter
  they said yes to, or, while their ask is still running, "The guest paid: can Kismet
  do …?" with the same answer link and deadline (the ask isn't sent again).
  `owner.trip_cancelled` on a cancel or a dropped boat. A change asks them again (7.2).

### 7.12 Turning it on
- Owner confirmation shipped in wave 4 with an `AUTO` OK for KOS fleet and pre-approved
  boats. Since 2026-11-10 (0098) no boat gets one: every booking waits on its owner's
  OK, so 223 KOS fleet boats wait on staff's call until their owners are set up and the
  boats move to them.

---

## 8. Money

### 8.1 The money card, worked example
**KOS-1042.** Kismet (Azimut 55), Miami, Sat Nov 7 2026, 10:00 AM–2:00 PM EST, 10
guests, a birthday.
- **Owner:** Bayview Marine LLC, paid by direct deposit. Kismet's 4-hour net is $2,400,
  and its margin is 15%. The cleaning fee is $150.
- **Add-on:** a Seabob, $300 to the guest, $200 to the vendor.
- **Captain:** Dan Ortiz, a $250 cost.
- **Broker:** Maria is a client of Coastline Concierge (an outside broker), so the trip
  is assigned to them, at their 10% of the trip price (Luke's B42).
- **The guest** paid the 50% deposit by card on Oct 19 and the balance by Zelle on
  Oct 30.

| | Amount | Detail |
|---|---:|---|
| **Guest pays** | | |
| Charter · Kismet · 4 hours | $2,760.00 | |
| Cleaning | 150.00 | |
| Seabob | 300.00 | |
| Service fee 3.99% | 128.08 | |
| **Total** | **$3,338.08** | |
| Deposit · card · Oct 19 | −1,669.04 | 50% |
| Balance · Zelle · Oct 30 · ref 8841 | −1,669.04 | Was due Sat Oct 31 |
| **Left to pay** | **$0.00** | Paid in full |
| **Where it goes** (admins) | | |
| Guest pays | $3,338.08 | |
| Owner gets · Bayview Marine LLC | −2,400.00 | 4-hour net · direct deposit · part held in their Stripe since the card deposit Oct 19, the rest topped up from KOS's balance at release · to release after the trip (a super admin's Release, B37), then "releases" with the run's day |
| Captain and costs | −450.00 | Captain Dan Ortiz $250 · Seabob vendor $200 |
| **KOS keeps** | **$488.08** | 14.6% of what the guest pays |
| Broker commission · Coastline Concierge | −333.81 | 10% of the trip price · owed, payable Sun Nov 8 by Zelle |
| Stripe fees | −48.70 | On the card deposit |
| **KOS net** | **$105.57** | |

### 8.2 How the numbers are worked out
- **Charter:** $2,400 net + 15% = $2,760, rounded up to $5 (already a multiple of $5).
  Rule 3.2.
- **Service fee:** 3.99% of charter, cleaning and add-ons: 3.99% × $3,210 = $128.079,
  rounded half up to $128.08. Rule 4 and Luke #4.
- **Deposit:** 50% of $3,338.08 = $1,669.04. **Balance due:** 7 days before the trip,
  Sat Oct 31. Rule 8.1.
- **KOS keeps:** $3,338.08 − $2,400 − $250 − $200 = $488.08. This is today's
  `kosRevenueCents` in `shared/money/revenue.ts`.
- **Commission:** a share of the trip price (Luke's B42): what the guest pays before tax,
  the service fee included. `commissionAmountCents(333,808, 1000)` = $333.81. A broker can
  check it against the price they quoted, and it tells them nothing about what KOS keeps.
  The rate and its basis are frozen on the commission row at booking: rows written before
  0099 stay a share of KOS keeps and say so ("20% of what KOS keeps"). The words come from
  one constant, `COMMISSION_BASIS_WORDS` (`shared/money/commission.ts`).
- **Stripe fees** are read from Stripe on each payment. Here, an illustrative 2.9% + 30¢
  on the card deposit ($48.70). The Zelle balance has none.
- **KOS net:** $488.08 − $333.81 − $48.70 = $105.57.
- **Cleaning stays with KOS.** Owner pay is the net only, so the $150 sits inside KOS
  keeps (open question 6).

### 8.3 Who sees what
- **Admins** see the whole card.
- **Brokers** see Guest pays, the payments and Send, then one line in place of "Where it
  goes": "Your commission $333.81 · estimate until the trip is done".
- **Owners** never see this card. Their charter page shows "You earn $2,400 = 4 hours at
  your $2,400 net".
- **Editing:**
  - Guest price lines change only in Edit trip, as today.
  - Clicking **Owner gets** or the costs opens a small dialog for admins.
- **The commission line** follows who the trip is assigned to: the broker it's
  assigned to earns, at their rate. That is the guest's broker when the trip was made;
  moving or unlinking the client later doesn't move the trip or its commission, and
  only a super admin reassigning the trip does. A trip assigned to an admin, or to
  nobody, has no commission line. A broker with no rate reads "No rate set".

### 8.4 The KOS fleet variant, and why fleet share matters
The same trip on a KOS fleet boat:

| | No fleet share (today) | With a fleet share net of $2,400 |
|---|---:|---:|
| Owner gets | KOS fleet · kept · $0.00 | KOS fleet share · kept · −$2,400.00 |
| KOS keeps | $2,888.08 (86.5%) | $488.08 (14.6%) |
| Commission at 10% of the trip price | **$333.81** | **$333.81** |

- Since the commission became a share of the trip price (B42, 0099), a broker earns the
  same on a KOS boat as on an owner's boat at the same price. (While it was a share of
  KOS keeps, they earned about 6 times more on a KOS boat.)
- A fleet share is still worth having for the margins: it's never paid out, it's counted
  as fleet income in Money > Financials, and every boat's margin compares like for like (open
  question 5).

### 8.5 The low-margin warning
When KOS keeps is under 8% of what the guest pays, the composer and the money card show
an amber line.

- *Example:* a 4-hour trip on a $1,200-net boat at 15%.
  - The guest pays $1,380 + $55.06 fee = $1,435.06.
  - With a $200 captain, KOS keeps **$35.06, 2.4%**.
- On a 15% margin, the captain eats most of KOS's share. Today the app hides that; now
  you see it before the quote goes out.

### 8.6 Payout dates
- **The old code was wrong for afternoon trips.** `autoPayoutDate` added 24 hours to the
  trip's end, then waited for the 15:00 UTC run. So a trip ending 2:00 PM EST Sat Nov 7
  was paid **Mon Nov 9**. Rule 11.2 says the day after.
- **The fix (built in wave 0):**
  - A trip boat is due on the first daily run on the **local day after the trip's local
    end date**. That's 10:00 AM EST / 11:00 AM EDT in Miami and Connecticut, an hour
    earlier in Chicago.
  - A trip that ends at exactly midnight belongs to the day before. So a trip ending
    12:30 AM Sunday is paid Monday, and one ending 12:00 AM is paid Sunday.
  - The rule is one pure module, `features/owner-payouts/domain/payout-date.ts`
    (`payoutDue`, `payoutRunAt`). The run, `autoPayoutDate` and the screens all use it.
  - `run-daily-payouts.flow.ts` selects by that local date instead of "now − 24 hours".
    The 24-hour setting (`RULES.ownerPayoutDelayHours`) is gone.
  - "Owed now" and recording a Zelle payout still go by "the trip is over". Only the
    automatic run and the dates on screen follow the local day.
- **The screens never write "the day after the trip" for a trip.** They print the date
  `autoPayoutDate` returns. Before the fix, KOS-1042's card says "releases Mon Nov 9";
  after it, "releases Sun Nov 8". Since Batch 9 no sentence promises "the day after the
  trip": `PayoutSetupCard` says KOS pays each charter "once it releases it after the
  trip", and Earnings "Each charter is paid once KOS releases it."
- "Releases" means the money leaves Stripe for the owner's bank. Banks take 1–2
  business days.
- **Only what a super admin released goes (Luke's B37, Batch 9).** The payout day is the
  earliest a trip boat's direct deposit can go; it goes on the first run after a super
  admin presses **Release** on it (Money > To release, Needs you, the owner face), and only
  to a bank a super admin approved (B39). Until then no screen prints a day for it:
  admins read "To release", the owner "Paid to your bank once KOS releases it". A
  release stands while the pay is as it was: a later decision on owner pay
  (`owner_pay_set_at` after it), or the boat moving to another owner, needs a new one.
  For Zelle, **Mark sent** is the super admin's release, and it records a Zelle only to
  an approved one. The owner's money from a card payment still goes into their Stripe
  balance when the guest pays (KOS controls every payout from it: manual payouts). What's
  held there goes to their bank by a Release even when the daily run doesn't pay the
  trip (they chose Zelle after the guest paid, or set up direct deposit again after the
  trip): To release lists it beside the Zelle row for the rest (`bankPartCents`).

### 8.7 Payout words
One set of words, in admin and the owner portal alike. It replaces `PAY_NOTES`,
`PAY_STATE_HELP` and `PayoutsList`'s `statusChip`. Each state has one sentence, shown
under the chip (not in a tooltip), and the sentence depends on how the owner is paid.

| Data | Owner sees (chip · sentence) | Admin sees |
|---|---|---|
| Pay set, trip ahead | **Upcoming** · Direct deposit: "Paid to your bank once KOS releases it, after the charter." Zelle: "KOS sends it by Zelle once it releases it, after the charter." | Owner pay set (Zelle: Owner pay set · Zelle due Sun Nov 8) |
| Direct deposit after the trip, not released | **To be released** · "Paid to your bank •••4421 once KOS releases it." | To release · **Release** (Held in their Stripe · to release, while some is held) |
| `HELD` after the trip, released | **Scheduled** · "Releases to your bank •••4421 Sun Nov 8." | Held in their Stripe · releases Sun Nov 8 |
| Direct deposit, released, nothing held | **Scheduled** · "Paid to your bank •••4421 on Sun Nov 8." | Releases Sun Nov 8 |
| Zelle, trip over, not sent | **To be released** · "KOS sends it by Zelle once it releases it." | Zelle due Sun Nov 8 · **Mark sent** |
| `PENDING` | **Sending** · "On its way to your bank. Banks take 1–2 business days." | Payout in flight |
| `PAID` | **Paid** · "Nov 9 · direct deposit •••4421" or "Nov 8 · Zelle" | Paid Nov 9 |
| Paid to a previous owner | **Paid to the previous owner** · "Ask KOS if that's not right." | Paid to the previous owner |
| Awaiting a decision | **On hold** · "The charter was cancelled. KOS is settling your share and will email you." | Decide owner pay · **Use $480** |
| Dispute open | **On hold** · "A card dispute is open on this charter." | Held: dispute |
| `FAILED` | **Problem** · "Your bank returned it. Update your bank." | Payout failed · **Open owner** |
| `REVERSED` | **Taken back** · "Returned after a cancellation." | Reversed |

- **Never** "set aside in your Stripe" for a Zelle owner.
- **Never** "within a day or two" (nothing automates Zelle).

---

## 9. Screen specs

These are the 12 screens to mock up, plus notes for the rest.
- **Theme:** dark glass with gold as the action color, using `GlassPage`, `GlassPanel`
  and `GlassStat`. Lists use `GlassPage fill`; every page shares one frame (see
  docs/UI-GUIDE.md, updated 2026-10-30).
- **Controls:** round, fat pill controls. Glass secondary buttons, never outline.
- **Chips:** coloured text chips with no icon circles. Role chips: Super admin gold, Admin
  indigo, Operations blue, Finance lime, Marketing fuchsia, Broker violet, Owner pink,
  Captain cyan, Crew emerald, Guest sky, Deactivated red.
- **No eyebrows, no subtitles.**
- **Mock dates:** "today" is Thu Nov 5, 2026 unless a screen says otherwise.

### 9.1 Admin Dashboard, `/admin`
**Purpose:** how the business is doing in a period for those who see the money, then
the day's work (Luke's Charter Dash: the trips coming up, what still needs doing, the
counts). Rebuilt 2026-11-19 from Luke's spreadsheet (it was Today: a hero, Needs you,
Next 7 days, Business and Recent money), and again 2026-12-21 for the staff roles (the
judge's design, `kosi-review-2026-12-09/backend/DASHBOARD-DESIGN-2026-12-21.md`). Needs
you lives in the bell (it lists every group, with Mine or Everyone), never on the page.
Tidied 2026-12-27 (Aidan): Cash position and Owner payouts came off the page (guest money
as it stands and what owners are owed are on Money > Financials, Right now and Owed to
owners), Upcoming trips lost its day strip, Performance moved to the top across the
page, and the figure tabs and trip rows became tiles.

**Who sees what** (BUSINESS-RULES 13.12)

| Viewer | Sees |
|---|---|
| Super admin, Admin, Finance (every trip + the economics), money on | The period row with Hide money; Performance across the page; then Upcoming trips beside Where bookings come from (Bookings \| GMV) and Broker commissions |
| The same, with Hide money on | Exactly what Operations see, with the switch showing as on |
| Operations (every trip, no economics) | The period row (no switch); Upcoming trips (chips in words, no amounts) beside Trips (a count chart) and Where bookings come from (counts only) |
| Marketing | Sent to Marketing > Calendar (`/admin/marketing/calendar`) |
| Any other admin login without every trip | Sent to its own first page, or `/403` with none |

Super admins and Finance also get **Company take** in Performance's aside (company view
and every region); admins don't. The page asks `getMoneyView` once and mounts only the
blocks `blocksFor` lists (`features/reports/domain/dashboard-plan.ts`): a money block that
isn't mounted never calls its door, so with money off no money is read and none reaches
the page. The mixed doors (Upcoming trips, Where bookings come from, Trips) decide for
themselves and send shapes with no amount: chip words, counts, trip slots.

**Regions**
- An sr-only h1 "Dashboard"; the tab title is "Dashboard".
- **Row 1, the period row:** on the left the period's words as the h2 ("November 2026")
  with ‹ › steps; on the right **Month · Year · All time** and the regions when there's
  more than one to pick from: the active ones, one that's off while trips sail there in
  the period, and the one picked; pills up to four, a menu past that (`PeriodControls`,
  the same as Money > Financials; the URL is the state:
  `?period=2026-11|2026|all&region=miami`), and, for someone who sees the money, the
  **Hide money** pill at the end. It wraps under itself on a phone.
- **Row 2, the period's money (money only):** Performance, the page's full width.
- **Row 3:** `GlassColumns split="7/5"`: Upcoming trips in the main column; the side is
  Where bookings come from and Broker commissions with money, or Trips and Where bookings
  come from without.
- One column below xl, in that order.

**Hide money**
- A round glass pill, "Hide money" with a switch (on = hidden), titled "Hides every
  amount on the Dashboard, for sharing your screen". Nothing under it.
- On, the page redraws in the same round trip as Operations see it. It's a cookie on this
  browser (`kos_hide_money`, path `/admin`, a year; off deletes it), not an account
  setting: no migration. Only someone who sees the money can set it (`setHideMoney`).
- It covers the Dashboard only: trip pages, Money, People, the bell and the KOS Agent still
  show amounts (the KOS Agent's `/api/admin/assistant` never receives the cookie).

**Blocks**
1. **Performance** (money, row 2, the full width): four figure tiles in one row, **GMV ·
   Expenses · Revenue · Trips**, each its period total (a label over a big number; the
   active one is lifted with a gold edge; two by two below a 44rem panel). Under them, on
   the left, one column chart of the active metric (never two axes): a month shows the 12
   months around it, a year its months, all time one bar per year; the period's bars
   gold, the rest muted, months booked ahead paler. Hover or focus shows the slot's four
   figures; a click opens that month or year. Expenses = GMV − KOS net (tax, owners,
   captains, add-ons, trip costs, commissions, card fees), so GMV = Expenses + Revenue.
   "Revenue" is KOS net. Super admins and Finance see the company take in the title's
   aside. Beside the chart (under it below a 60rem panel) Luke's month block, **Guest
   payments**, as a short ledger with a thin segmented bar over it: **Total**, **Paid**,
   **Balance**, and set in under the Balance its two parts, **Due on trips ahead** and
   **Owed on sailed trips**; a link to To collect.
2. **Upcoming trips** (everyone, row 3's main column; a link to All trips): four figure
   tiles in Performance's style (four across from a 38rem panel), each the trips it
   lists, a two-boat trip once:
   - **Next 30 days** (the default): every trip leaving in the 30 days.
   - **Next 7 days**: today and the six days after.
   - **Not ready** (amber above zero): a trip in the 30 days with an amber owner chip
     (Waiting on owner, KOS fleet, no OK) or No captain.
   - **Balance overdue** (amber above zero): a trip in the 30 days whose balance is
     overdue (not while a bank payment that covers it is clearing).
   Every amber chip belongs to a trip counted under Not ready or Balance overdue. Every
   tab runs from the team's today: a trip whose own zone is still on the team's yesterday
   (Chicago for an hour after midnight in New York) isn't listed or counted
   (`fromTeamToday`, since 2026-12-21). Under the tiles every boat the tab lists, by day
   (sticky headings "Today", "Tomorrow", "Sat, Dec 26", with "N trips"), scrolling inside
   the panel from xl (about 600px). There is no chart in this block (the day strip came
   off 2026-12-27). On the two window tabs Today is always first ("Nothing sails today."
   when nothing does). Before the first day of each later Tuesday-to-Monday week a muted
   line: "Week of Tue, Dec 29" and its trips. A boat is a tile: its photo (44px, a ship
   without one); the time out ("10:00 AM–2:00 PM") and the boat; under them guest · N
   guests · the trip ref · "Pickup at Bayside Marina" when set; then the chips, on the
   right from a 46rem panel and under the words below that, quiet when it's there and
   amber only when missing: **Underway** (gold) while it's out today, **Owner OK /
   Waiting on owner / KOS fleet / KOS fleet, no OK**, **Capt. Luis / No captain**, and the
   money: **Paid / $1,200 due / $1,200 overdue / Not calculated yet** with money shown,
   **Paid / Balance due / Balance overdue / Not calculated yet** without; a balance a
   bank payment still clearing covers reads **Payment clearing** either way, quiet,
   never amber (2026-12-29). A tile opens the
   trip. Empty: "Nothing sails in the next 30 days." (no tabs); per tab "Nothing sails in
   the next 7 days.", "Every trip in the next 30 days has its owner's OK and a captain.",
   "No balance is overdue."
3. **Trips** (no money only, row 3's side, first): Luke's charters per month, counts
   only. Aside "42 trips" (the period's). One column chart: the 12 months around a picked
   month, a year's months, or a bar per year for all time; the period's bars gold, the
   rest muted, booked-ahead months paler; the tooltip says the trips only; a click or
   Enter opens that month or year. The same bars as Performance's Trips tab. "N trips are
   being recalculated" when figures are behind.
4. **Where bookings come from** (everyone, row 3's side): trips booked in the period (by
   when they were booked, as Financials) by source, a donut with the total in the middle
   and a ranked list (count, share, a thin bar). With money, **Bookings | GMV** pills.
   Without, no pills and no GMV anywhere: the door zeroes the gross before ranking, so
   even the order of a tie doesn't say which source took more. Direct, Referral, Broker,
   Website, Boatsetter and GetMyBoat have their own hue; the rest share "Everything else"
   in the donut but keep their rows. Empty: "No trips booked in December 2026."
5. **Broker commissions** (money and commission view-all, row 3's side, under Where
   bookings come from): earned on the period's trips, by broker, as ranked bars, "est."
   while an estimate, paid beside it; a link to Commissions. Empty: "No commissions in
   November 2026".

Not on the Dashboard (since 2026-12-27): guest money as it stands (held for trips not
sailed, sent to owners, on hand, what guests owe) and what each owner is owed. They are
on Money > Financials (Right now, Owed to owners), and Money > To pay pays the owners.

**States**
- Loading: each block has a skeleton the size of the real one (Upcoming's with its tab
  row); blocks rise in one after another.
- Error: a "Couldn't load this · Retry" pill inside the block; the other blocks still
  render.

**Mobile:** one column, the period row wrapping (the Hide money pill on its own line),
the figure tiles two by two, Guest payments under the chart, the upcoming list at its
natural height with the chips under the words; no sideways scroll.

### 9.2 Trips, the one place leads and trips live, `/admin/trips`
**Purpose:** every lead and trip, and who has the ball.

**Regions:** `GlassPage fill` with `AdminListShell`. One toolbar row:
- "Trips" and a round gold **+** (the New trip or lead sheet)
- the search pill
- lane pills, scope pills, Filters

Then the table.

**Lane pills, with counts**

| Pill | What's in it |
|---|---|
| **Open** (default) | Everything not Done or Closed, sorted by the next deadline |
| **New** | Leads (NEW, REPLIED) and Requested trips |
| **Quoted** | Quoted trips, sorted by when the hold ends |
| **Booked** | Reserved and Confirmed |
| **Done** | Completed |
| **Closed** | Lost, Cancelled, and closed leads |

- Search looks across every lane, so there's no All pill.
- "Waiting on owner" is not a stage. It's the **Waiting on** filter (Us · Owner ·
  Guest) and the Next column's chip.
- **Scope:** Mine · Unassigned · Everyone (admins; a broker's list is only their own).
- **Filters:** region, source, boat, owner (only ever the boat's owner), assigned (the
  admins, then each broker with a trip or lead, as "Coastline Concierge · Broker"),
  dates, waiting on.

**Columns**
1. **Trip:** "KOS-1042", or "Lead". Under it, muted: Request, Staff or Instant Book.
2. **Guest**
3. **Boat and when:** "Kismet · Sat Nov 7 · 10 AM–2 PM". A lead shows what they asked:
   "Wants Sat Nov 21 · 12 guests · sandbar".
4. **Next:** one gold verb button when the ball is with us, otherwise a countdown chip:
   **Owner · 18h left** (pink), **Guest · pay by 9 PM** (sky), **Ready** (green). The time
   is on the team's clock ("pay by 2 PM EST" when the boat is on another one).
5. **Total**
6. **Paid:** Unpaid · Deposit · Paid · Overdue
7. **KOS keeps** (admins, can be hidden)
8. **Assigned** (admins): avatar, or **Claim**. A broker has a small "Broker" tag beside
   the name, in text with no icon (2026-11-05).

**Sample rows**

| Trip | Guest | Boat and when | Next | Total | Paid | KOS keeps | Assigned |
|---|---|---|---|---|---|---:|---|
| Lead | Priya Shah | Wants Sat Nov 21 · 12 guests · sandbar | **Reply** | Budget $3,000 | — | — | Claim |
| KOS-1055 · Request | Omar Haddad | Kismet · Sat Nov 28 · 11 AM–3 PM | Owner · 21h left | $3,338.08 | Unpaid | $488.08 | Jane |
| KOS-1051 · Staff | Sofia Grant | Lady Grey · Sat Nov 14 · 10 AM–2 PM | **Answer for Harbor Line** | $2,610.45 | Unpaid | $312.40 | Ana |
| KOS-1049 · Staff | Tom Reyes | Sundance · Sun Nov 15 · 12–4 PM | Guest · pay by 9 PM | $4,150.62 | Unpaid | $596.10 | Jane |
| KOS-1047 · Request | Chris Lee | Wavelength · Sun Nov 8 · 1–7 PM | **Assign a captain** | $6,208.33 | Paid | $702.85 | Jane |
| KOS-1042 · Staff | Maria Alvarez | Kismet · Sat Nov 7 · 10 AM–2 PM | Ready | $3,338.08 | Paid | $488.08 | Jane |
| KOS-1038 · Staff | Ben Carter | Lady Grey · Tue Nov 10 · 11 AM–3 PM | **Send Ben the balance link** | $3,608.45 | Overdue | $402.09 | Ana |

**Actions**
- A row opens the trip page or the lead face.
- The Next button works in place, opening its own dialog.
- Admins claim and assign from the row. A broker's row is the broker's: a plain admin
  can't move it, and its Assigned reads "Only a super admin can move a
  broker's trip." (or lead) on hover. A super admin's menu also offers the guest's own
  broker, tagged Broker.

**States**
- Empty lane: one sentence per lane ("Nothing quoted.").
- No search match: "Nothing matches 'smith'".
- Loading: `AdminListLoading`.
- Error: a glass row with Retry.

**Mobile**
- Each row becomes a card: guest and ref on top, boat and when in the middle, the Next
  button or chip full width at the bottom.
- Pills scroll sideways; filters open in a sheet.

### 9.3 The trip page, `/admin/trips/[id]`, with its lead face at `/admin/trips/leads/[id]`
**Purpose:** one booking in one reading order, the money in one card, the next step on
the gold button.

**Mock state:** KOS-1042 as of Thu Oct 29. The deposit is paid, the owner said yes,
Captain Dan is assigned (so it's Confirmed), and the balance is due Sat Oct 31.

**Regions**
- The header, full width.
- Below it, 8 columns on the left (Messages with the guest, then Trip details, then the
  Timeline) and a 4-column money rail on the right that stays in place as you scroll.

**Header**
- The boat's photo.
- **"KOS-1042" above "Maria Alvarez"** (the name links to her person page). Under the
  name, only "Created 11 days ago". No stage chip, no source.
- **Right side:**
  - the stage-aware headline number: **Balance due $1,669.04 · Sat Oct 31**
  - the gold **Send Maria the balance link**
  - glass **Edit trip**
  - ⋯: Assign to, Mark lost, Reserve with pay later (admins), No-show, Reopen, **Cancel
    and refund**
- **Contact band,** one line lined up with the name: maria.alvarez@example.com · (305)
  555-0118 (both copy) · **Assigned to Jane** (inline picker).
- **Who Assign to offers:** the admins, and for a super admin the guest's own broker
  too, tagged Broker. A broker's trip shows their name with the Broker tag; for a plain
  admin it's read only, saying "Only a super admin can move a broker's trip." The lead
  face says "lead".

**The gold button, by state**

| State | Button |
|---|---|
| Lead, not replied | **Reply** |
| Lead, replied | **Build the trip** |
| Staff draft on an owner's boat | **Ask Bayview and send** (the quote goes now, with the ask) |
| Staff draft on a KOS fleet boat | **Send the quote** |
| Booked, a KOS fleet boat without its OK | **Record the owner's OK** |
| Asked, waiting on the owner | none (the owner line has the countdown) |
| Owner said no | **Offer another boat** |
| Quoted, owner said yes, hold ends within 12 hours | **Nudge Maria** |
| Paid, but the dates were taken | **Move or refund** |
| Reserved, a boat has no captain | **Assign a captain** |
| Reserved, a boat's captain is on another trip then | **Change the captain** |
| Balance overdue (not while a bank payment is clearing) | **Send Maria the pay link** |
| Cancelled, owner pay not decided | **Decide Bayview's pay** |
| Confirmed and paid in full | none; the headline reads "Paid" |

**Left, top: Messages** (since 2026-11-07, 3.6), under the price editor while it's open:
the trip's thread with Maria, the updates among it, and the composer, with "Awaiting
reply" while her message is the newest and Open in Messages.

**Left, below: Trip details** (one panel, with Boat, Captain and Crew together on the first
row, as in the September round 3 layout)
- **Row 1:** Boat **Kismet** (link; ⋯ Change or Drop) | Captain **Dan Ortiz** (Change) |
  Crew (Add).
- **The owner line,** under the boat: **Bayview Marine LLC** (link to the owner face) ·
  (305) 555-0172 (tap to call; admins) · "Said yes by link · Oct 18,
  4:10 PM". The other states it can show:
  - "Asked by text and email 40 min ago · answer by 6:00 PM" [Ask again] [Answer for
    Bayview]
  - "No answer by 6:00 PM · date held until 8:00 PM" [Answer for Bayview] [Ask again]
  - "Said no: not at this price" [Change pay and ask again] [Offer another boat]
  - "Owner not set up: call them and record their OK" (KOS fleet), or "OK recorded
    automatically · Thu, Nov 12" on a trial trip from before 2026-11-10
- **Row 2:** From Sat Nov 7, 10:00 AM | To 2:00 PM.
- **Row 3:** Guests 10 | Pickup Miami Beach Marina | Occasion Birthday.
- Then guest notes and staff notes.
- **A second boat** turns this into one compact block per boat. "Add a boat" is a
  full-width glass button at the bottom of Edit trip.
- **Edit trip** turns this panel into the editor (`TripEditor`), and the money card
  previews live.
- **The Code box** (since 2026-12-23) sits beside Discount in the price editor, for the
  team; the Discount box holds hand discounts only. It's checked as you type for this
  guest: what it takes off, or why it doesn't work. Once the trip is booked, or has a
  payment on it, the code shows with the reason it can't change. A broker has no Code box.

**Left, below: Timeline**
- The reply box on top: **Email · Text · Log a call · Note**.
- Entries newest first. Automatic lines carry an **Auto** chip and the owner's an
  **Owner** chip:
  - "Auto · Balance reminder sent to Maria by email · Oct 28, 9:00 AM"
  - "Jane assigned Captain Dan Ortiz · Oct 22 · Trip confirmed"
  - "Auto · Deposit $1,669.04 received by card · Oct 19"
  - "Auto · Quote sent to Maria by email · Oct 18, 4:10 PM"
  - "Owner · Bayview said yes by link · Oct 18, 4:10 PM"
  - "Auto · Asked Bayview by text and email · answer by Oct 19, 2:15 PM"
- A failed message shows in red with Retry.

**Right: the money card** (8.1), with a green **Record payment** in its header.
- For this mock: Deposit · card · Oct 19 −$1,669.04, and **Balance due $1,669.04 · Sat
  Oct 31**.
- A bank payment still clearing (rule 8.3: off since 2026-12-26, kept as a safety net)
  is its own greyed line under the payments, "Balance · bank debit · clearing · Not
  received yet". When it covers what's left, the box isn't gold and reads **Balance
  clearing · A bank payment covers it · nothing to collect**, with no pay link to send
  below. **Record payment** then says a bank payment is clearing, offers no "the
  balance" shortcut, and asks once more before it records (Continue anyway).
  Since 2026-12-29 the last line also says what happens next: when more is clearing than
  is left, "· $2,500.00 to refund if it lands" (on Paid in full too, and "to refund if
  it lands too" on Refund due); when it covers only part of a booked trip's balance,
  "· $500.00 clearing · $540.00 to collect". Nothing is offered to send while a bank
  payment is clearing, a quote or the pay link: the guest can pay nothing online until it
  lands, and a pay link sent from anywhere else is refused ("A bank payment is still
  clearing on this trip. The guest can pay the rest online once it lands." when it
  covers part, "A bank payment that covers the balance is still clearing." when it
  covers all). So nothing offers it (live since 2026-12-30): once the rest is
  overdue the trip page and the Trips list no longer offer "Send Maria the pay link".
  With nothing more urgent to do the Trips list reads "Guest · payment clearing", on a
  Completed trip too (Waiting on: Guest finds it), sorted by its due date after the
  urgent rows; the trip page has no gold button, and its money card says what's
  clearing and what's to collect. The bell's overdue row says what's clearing
  ("KOS-1038 · Ben Carter · $500.00 clearing").
- **Record payment asks before it records** in two cases, in one dialog ("Before you go
  on", "Check these first. You can still go ahead.", Continue anyway): a bank payment is
  clearing on the trip, or the amount is above what's left to pay ("This is $50.00 more
  than what's left to pay on this trip. Record it only if the guest paid that much.",
  2026-12-29). The second is judged when it's saved, so a form left open while the guest
  paid by card, or while a colleague recorded the same Zelle, is caught when that leaves
  less than the amount being recorded (a repeat within the balance, such as the deposit
  twice, isn't: BACKLOG section 3). Never refused.
- Then "Where it goes" (admins), as in 8.1.
- A code is its own line ("HOLIDAY: 10% off the charter"). Its warnings are in amber, even
  while the card is folded: the charter is under its smallest, it's past its limit, or the
  trip is now a broker's or a booking site's. A trip with no price yet reads "HOLIDAY is on
  it: 10% off the charter once it has a price."
- At the bottom: **Send to Maria**, with Email and Text ticks, **Send the link** and Copy
  link.
- **Change the deposit or due date** (under the card's notes) opens **Deposit and due
  date** for admins, super admins and Operations (`trip:set-schedule`). For anyone
  without pay later (Operations, since 2026-12-22) the Deposit hint reads "50% or more:
  only an admin can go lower." (the usual deposit from Settings, or the trip's own when
  an admin set it lower), and the Balance due on hint adds "No later than {the trip's
  first day}." (or a later date an admin already set). Going past either shows the
  server's words under the field ("Only an admin can set a deposit that low.", "The
  balance can't be due after the trip starts. An admin can put a trip on pay later.")
  and Save stays off. For anyone without pay later (Operations, and a broker changing
  their own trip before it's booked), moving the trip earlier, or adding an earlier
  boat, is refused when it would leave the trip's due date, whoever set it, after the
  new first day; only a date already after the old first day (an admin's) stays.
  Operations see "The balance would be due after the trip starts. Move the due date
  earlier first, or ask an admin."; a broker, who can't change the due date, "The
  balance would be due after the trip starts. Ask the KOS team to change the due date
  first."
- Each payment row has ⋯ Refund / Correct.
- It replaces `BreakdownPanel`, `EconomicsPanel`, `PaymentsPanel` and `SendToGuest`.

**The lead face,** `/admin/trips/leads/[id]`
- The same header, with **"Lead"** where the number goes. The gold button is **Reply**,
  then **Build the trip**. ⋯ holds Close (with a reason) and Reopen.
- **Left: What they asked:** date (flexible?), guests, boat, region, occasion, budget,
  and their message.
- **Below it: Free boats** for their date and group, up to 6. Each shows its price,
  KOS keeps (admins), an "Asks owner" chip on an owner's boat, and **Use**, which opens the
  composer prefilled.
- **Right:** the money card shows only "Budget $3,000".
- There's no owner line until a boat is picked.

**States**
- Loading: skeletons for the header and the panels.
- Not found: "This trip doesn't exist or was merged" with Back.
- Lost or Cancelled: no gold button; the money card shows what was kept and what was
  refunded.
- A failed action shows its error in plain words under the button ("Kismet is already
  busy 1–3 PM. Pick another time.").

**Mobile**
1. The header stacks: photo, number, name, headline number, then the full-width gold
   button.
2. The money card, collapsed to "Balance due $1,669.04 · Sat Oct 31"; tap to expand.
3. Trip details.
4. The timeline, with the reply box docked at the bottom.

### 9.4 The composer, `/admin/trips/new`
**Purpose:** from a lead or a phone call to a quote, without picking a boat blind.

**Regions:** the form on the left; a sticky **Price and money** panel with Save on the
right.

**Left, in order**
1. **Guest:** prefilled from the lead, or search or create. It warns when that email or
   phone already exists. In the team's composer a broker's client reads "Client of
   Coastline Concierge", in the results and once picked.
2. **When and who:** date, start, length chips (2, 3, 4, 6, 8 hours, Day), guests,
   region.
3. **Free boats:** the shared Find a free boat component.
   - Only boats that are free, big enough, inside operating hours and notice, and with no
     import clash.
   - Each card shows the photo, name, seats, the all-in price for that length, **KOS
     keeps** (admins) and an "Asks owner" chip on an owner's boat.
   - Sample for 12 guests, Sat Nov 21, 10 AM, 4 hours:

     | Boat | Seats | All-in price | KOS keeps | Chip |
     |---|---|---:|---:|---|
     | Kismet · Azimut 55 | 12 | $3,026.11 | $376.11 · 12.4% | Asks owner |
     | Sundance · Pershing 62 | 13 | $3,795.64 | $545.64 · 14.4% | Asks owner |
     | Sea Major · Azimut 60 | 12 | $3,327.68 | $3,077.68 · fleet | KOS fleet |

   - "Show busy boats" at the bottom greys them in with the reason ("Wavelength · busy
     9 AM–3 PM").
   - "Add a boat" adds a second picker.
4. **Add-ons and discount** ("Add-ons and code" for staff who can't give a discount; a
   broker's is Add-ons and other lines, with neither). The Code box beside Discount is
   checked as you type, for this guest and whoever the trip goes to. A code that doesn't
   work stops the save. A lead doesn't keep a code.
5. **About:** source, occasion, **Assigned to**. With nobody picked it names who the
   trip or lead goes to: "Coastline Concierge (their broker)" for a broker's client (not
   on a Boatsetter, GetMyBoat or Bach source), the lead's assignee when building from a lead
   they may still have, otherwise "Me". When it goes to a broker, a plain admin can't
   change it: "Only a super admin can move a broker's trip." A broker's composer has no
   Assigned to: it's theirs.

**Right: Price and money**
- The guest lines and total, then the deposit and when the balance is due.
- Admins also see: Owner gets → Captain (estimate) → Costs → **KOS keeps $ and %** →
  Commission, when the trip goes to a broker ("Broker commission · Coastline Concierge ·
  20%", or "no rate set").
- The amber line when KOS keeps is under 8%.
- For KOS-1042: Charter $2,760.00 · Cleaning $150.00 · Seabob $300.00 · Service fee
  $128.08 · **Total $3,338.08** · Deposit $1,669.04 to book, balance by Sat Oct 31.
  Admins: Owner gets $2,400.00 · Captain $250.00 · Seabob cost $200.00 · **KOS keeps
  $488.08 (14.6%)** · Broker commission · Coastline Concierge · 20% $97.62.

**Save area**
- Email and Text ticks, and the hold length.
- **One gold button whose words change:**
  - "Save lead" when there's no boat yet
  - "Ask Bayview and send" on an owner's boat: the quote goes now, and the owner is asked
    with it
  - "Send the quote" for KOS fleet boats, or when **"I already have the owner's OK"** is
    ticked (By phone / By text, with an optional note; for any boat, KOS fleet too)
- Glass **Save draft** beside it.

**States**
- A boat with no rates: "No rates yet. Set them on the boat" (link).
- An owner's boat with no net: admins type owner pay; brokers see "Ask an admin to set
  owner pay", and the button is disabled with that reason.
- Nothing free: "Nothing free for 12 guests at 10 AM. 3 boats are free at 2 PM."
- The price preview fails: an inline Retry, and Save is disabled.

**Mobile:** one column. The price panel is a bottom bar showing the total and the gold
button; it expands into the full panel.

### 9.5 Calendar, `/admin/calendar`
**Purpose:** is a boat free, and what's booked.

**Regions**
- The **Find a free boat** bar: date, start, length chips, guests.
- Filters: region, size, owner.
- The boats × days grid: 14 days by default, or Week and Month.

**Content**
- Boat rows (thumbnail and name) by days.
- Cells show trips (gold pills, "10a–2p Maria"), holds (dashed, "Held for Omar · owner
  asked"), blocks (hatched, "Owner using it") and imports (striped, "Boatsetter").
- With Find filled in, the rows narrow to boats free for that slot, sorted by fit, each
  showing the all-in price for that length. **This is the same query and component as
  the composer's Free boats.**
- Sample: Find = Sat Nov 21 · 10 AM · 4 hours · 12 guests gives "3 boats free": Kismet,
  Sundance, Sea Major.

**Actions**
- Click an empty cell → New trip, prefilled with that boat and slot.
- Click a trip → the trip page. Click a boat name → the boat page.
- Admins can drag across a boat's row to block days.

**States**
- Nothing free: "No boat is free for 12 guests on Sat 10 AM–2 PM. Try 2–6 PM." (the next
  free slot).
- Loading: a grid skeleton.

**Mobile:** a day list ("Sat Nov 21 · 9 boats free"), with Find on top.

**A broker's Calendar** (`/brokers/calendar`, 2026-11-05) is this grid, read-only. Their
own trips, and those trips' holds, read as here and open. Everything else (someone
else's trip or hold, an unassigned one, a checkout, a block, an imported event) is one
quiet **Busy** with its hours, or no hours for a whole day: no guest, number, link,
status, note or summary, and it opens nothing. The key reads Your trip, Held, Busy.
Find a free boat gives a broker "Busy 10 AM–2 PM" for every busy boat, blocks included.
An admin who opens `/brokers/calendar` sees the same.

### 9.6 Directory, `/admin/directory`
**Purpose:** one directory of everyone KOS deals with. It ends "Customers vs Users". It
was People, at `/admin/people`, until 2026-12-21; every old address redirects (3.4).

**Regions:** a toolbar, then the table. The toolbar holds:
- "Directory" and a round gold **+**. The sheet asks for name, email, phone and "What are
  they?" (Guest · Owner · Captain · Crew · Broker). Owner opens the owner sheet.
  On the Owners pill the + is **New owner** and opens the New
  owner sheet straight away (`?role=owner&new=1`); everywhere else, and from the top
  bar's + menu, it opens Add person.
  - **Broker** shows only to a super admin (since 2026-11-06). KOS's own staff are
    invited from Settings > Workspace members (3.5; since 2026-12-21, Settings > Team
    until 2026-12-22): a super admin sees "Adding someone to your workspace? Invite them
    from Settings > Workspace members." in the sheet.
  - **Broker** takes a first and last name, an email, an optional phone and a required
    **Commission %** ("Give their rate: with none, their trips earn nothing."). One save
    makes their login with the broker role and their outside broker record at that rate,
    then emails them how to sign in ("You've been added to KOS Yachts as a broker.").
    An older broker record with no login and that email (never a team one, never one
    with a login) becomes theirs: the same record, at the rate typed, active again; the
    toast says so. An email that's already a login's is refused on the Email field, with
    **Open their page** ("They already have a login: open their page and turn on Broker
    in Access."; a broker, an admin and a deactivated login each get their own words).
  - Staff who can't add a guest (Finance, Marketing) get no **+** and no sheet.
    Operations get Guest, Owner, Captain and Crew.
  - **Captain** and **Crew** make the login, then the page opens Make a captain or Make
    crew, which ask for notes only. A captain's license goes in Captain details later;
    a trip still refuses a captain with no license expiry on file.
- the search pill
- pills: **Everyone · Guests · Owners · Crew · Brokers** (on 2026-12-21 the Staff pill
  went to Settings > Team, Settings > Workspace members since 2026-12-22, and the Mailing
  list view to Marketing > Mailing list; `?role=staff` and `?list=email` go there)
- filters: Marketing email OK (Email list OK until 2026-12-21, renamed so it isn't taken
  for the Mailing list; since 2026-12-23 whoever gets offers and news by email), Texts OK,
  Has a login, Deactivated (Crew and Brokers offer Deactivated only: everyone listed there
  signs in)
- since 2026-12-23, someone KOS has only as an address on the mailing list (no login, trip
  or lead) is on no pill and in no count until they sign up, ask or book; an empty search
  says so

**Rows** (rebuilt 2026-10-30: Everyone is people only)
- **Everyone lists people only,** one row per person: a customer joined to its login; a
  login with no customer (staff, captains); an older broker record with no login (Broker
  chip, "No login"; no screen makes one since 2026-11-06, and its ⋯ deletes it). A person who only
  uses the owner portal gets a row too, with the pink Owner chip. The Owner chip means
  "on an owner account's team"; their page says which ("Owner of Test Owner").
- **Brokers lists outside brokers who sign in** (the broker role, not an admin, not a team
  record; since 2026-11-06), deactivated ones too with their red chip. A broker record
  with no login is only under Everyone.
- **Owners lists the owner accounts only,** the businesses KOS pays, one row per owner
  record named by the business ("Bayview Marine LLC"). They're never in Everyone, and a
  row opens the owner face.
- **KOS fleet** is pinned first under Owners, with a "Kept by KOS" chip.
- Sorted by last activity, so the 107 imported logins that never booked sink.
- Trial: Everyone went from 294 rows to 291 (the owner accounts out, the one
  owner-portal-only person in).

**Columns by pill**

| Pill | Columns |
|---|---|
| Everyone | Person + role chips · Email · Phone · Last activity |
| Guests | Person · Email · Phone · Trips · Booked value · Last trip |
| Owners | Owner (+ "Kept by KOS") · Phone · Boats · Paid by (Direct deposit / Zelle / **Not set** in amber) · Owed now · **People** |
| Crew | Person · Captain or Crew · Next trip · Trips this month · License expires |
| Brokers | Broker · Phone · Commission ("Not set" with no rate) · Owed · Paid this year (Team or Outside went on 2026-11-06) |

Since 2026-12-21 the money columns follow the viewer's permissions (BUSINESS-RULES 13.7):
Paid by and Owed now on Owners need `payout:view` (without it the pill reads Owner ·
Phone · Boats · People, and the door sends no Paid by), and the Brokers pill's
Commission, Owed and Paid this year need `commission:view-all` (without it the pill reads
Broker · Email · Phone). Admins see them all. A person page's trips carry no owner-pay
flag (no owner pay set, a decision waiting) for staff without `trip:view-economics`, as
Trips, the trip page and Needs you don't.

**The Owners pill's People column** (it replaced Portal on 2026-10-30) names the account's
team: owners before managers, then by when they joined, two names then a muted "+N more"
("Test Owner, Aidan Alexander"). A muted "Invited" when only an invite is open, a muted
"No one yet" when there's nobody, and "—" for KOS fleet. On the owner face, the Team
block's names link to each person's page, so a person and their owner account link both
ways.

**Sample rows (Everyone)**
- Maria Alvarez · Guest · maria.alvarez@example.com · (305) 555-0118 · Nov 5
- Rob Hale · Owner · rob@bayview-marine.example · (305) 555-0172 · Nov 5
- Dan Ortiz · Captain · Nov 4
- Coastline Concierge · Broker · Oct 18
- Jane Park · Admin · Nov 5

**Actions:** a row opens the person page (Everyone and the people pills) or the owner face
(Owners). Adding a list of people is on Marketing > Mailing list (3.3).

**States:** "No one matches." for search. On Everyone it adds where the businesses went:
"No one matches. Try a name, an email or a phone number. Owner businesses are under
Owners." "No brokers yet." for an empty pill; standard loading and error.

**Mobile:** cards with name, chips, a tap-to-call phone, and one key number per pill
(Owed now, Next trip, Trips). Owners shows the name, the phone line and Owed now; the
People column is hidden.

### 9.7 The owner face, `/admin/directory/owners/[id]`
**Purpose:** an owner's whole relationship with KOS on one page. It's the owner console
plus what only admins can do.

**Header**
- "Bayview Marine LLC" with a neutral **Owner account** tag beside it (under it on a
  phone; KOS fleet adds "Kept by KOS"), and one line: "Paid by direct deposit •••4421 ·
  Portal: 2 people · Agreed to texts Oct 2". For Zelle, "Paid by Zelle (305) 555-0172";
  with nothing set, "**Not set up**" in amber. The pink Owner chip is only ever a person
  on a team (since 2026-10-30).
- Contact band: ops@bayview-marine.example · (305) 555-0172, each copying on click (the
  trip page's `ContactLine`). With neither, the amber "Add an email or phone so the app
  can ask them for OKs" band and its gold Add contact.
- Actions on the right: glass **Open as owner** (their portal, read-only, as they see it),
  and ⋯ with Delete for an owner with no boats. KOS fleet has neither. Inviting and
  editing are in the Team and Details blocks. Open as owner shows the owner's money, so
  it's only for staff who see it (`trip:view-economics` and `payout:view`, admins today):
  the button shows only to them, and the server checks it when the view starts and on
  every page it opens (since 2026-12-21).

**Blocks, in order** (each only when it has something)
1. **Waiting on them:** KOS-1055 · Kismet · Sat Nov 28 · 11 AM–3 PM · "answer by Fri
   2:15 PM" [Ask again] [Answer for Bayview].
2. **Boats:** cards. "Kismet · Azimut 55 · Live · Asks owner · nets 5 of 5 · next Sat
   Nov 7". "Move boats here" at the bottom. Moving boats moves who is paid for their
   trips, so "Move boats here" and each boat's "Move to another owner" need
   `owner:move-boats` (admins and super admins, as before; since 2026-12-21).
3. **Money:** the same statement component the owner sees on Earnings: "Next payout
   $2,400 · Sun Nov 8", then rows with the payout words (8.7). Super admins also get
   **Release** on direct deposit for a trip that's over, **Mark Zelle sent** and **Void**
   on Zelle rows (B37). A new or changed Zelle or bank (the owner's first included) shows
   first, "Waiting for a super admin's approval: Zelle sam.r@example.com (was
   sam@example.com) · Nothing is paid to it until then", with **Approve** for a super
   admin (B39). Approve asks them to call the owner on a number they already have, and
   approves only what it showed: if the details changed since, nothing is approved.
   Release reads "Approve their bank to release" until then.
4. **Team:** Rob Hale (Owner), Kim Hale (Manager); Invite, Resend, Remove. Each name
   links to that person's page (`TeamPanel memberHrefBase="/admin/directory/"`); the owner
   portal's own Team page has no links. The Owner role sees the owner's money, so
   inviting someone as an Owner, making a member one, or taking someone out of the Owner
   role (another role, or Remove) is an admin's (`owner:members`), as is any role for
   someone with a KOS team login, who joins an owner only on an admin's invite (never on
   an owner's own). Each invite, role change and removal, and such a join, goes on the
   Timeline (since 2026-12-21).
5. **Details:** row editing for kind, contact email and phone, how they're paid, Zelle
   contact (any admin; "A new Zelle waits for a super admin's Approve before anything is
   paid to it"), **Agreed to texts** (with the date), admin notes. The header's "Paid by
   …" adds "· waiting for approval" in amber while it waits. The contact email's line
   says it "Gets every booking request. Once someone has joined, it gets them without
   the pay." (since 2026-11-09). Until someone is in the Owner role, the contact gets
   the owner's pay emails and texts, so changing the contact email or phone, or ticking
   Agreed to texts, needs `owner:members` (admins) then; every contact change goes on
   the Timeline (since 2026-12-21).
6. **Timeline:** asks, answers, payouts, listing edits ("Rob updated Kismet's photos ·
   Nov 2").

**KOS fleet variant:** Money becomes "Kept by KOS", showing KOS keeps on fleet boats this
month. No Team, no payout setup, no invite.

**Money by permission** (since 2026-12-21, BUSINESS-RULES 13.7): the page loads its money
block by block, each only for staff who may see it, so a missing permission leaves that
block out and the rest of the page shows. How they're paid (the header's "Paid by", the
Details rows How they're paid and Zelle contact, what waits for approval) and the Money
block need `payout:view`; Kept by KOS needs `trip:view-economics`. Without `payout:view`
a Details save keeps their Zelle as it is. The Timeline, like every staff timeline,
shows someone without the money permissions only the lines listed as money-free: no
payouts, pay statements or payout-detail changes, no net-rate changes, and an email to
the owner reads as what it was ("Their pay was sent"), not its subject (BUSINESS-RULES
13.7, `timelineForViewer`). An owner's own words on their yes, their no or a problem
they reported show with any dollar figure read as "an amount", and a no for the price
without the owner's note; a trip page's owner line reads the note the same way
(`ownerWordsFor`). Admins see everything as before, except the company's own
income and overhead (super admins, `company:view`).

**States**
- An owner with no email or phone: a red row "Add an email or phone so the app can ask
  for OKs".
- A new owner: "No boats yet · Move a boat here".

**Mobile:** one column, in the order above, except that until someone joins the Team
block (with the invite) comes first (since 2026-11-09).

**The person page,** `/admin/directory/[id]`, follows the same pattern (rebuilt 2026-10-30):
- **Header** (glass, no photo)
  - Back arrow, the avatar (hidden on a phone) and the name. The role chips sit right of
    the name from 640px up and on their own line under it on a phone, in the order
    Deactivated (red), Super admin or Admin, Broker, Owner, Captain, Crew, Guest, then "No
    login". They're display only, with no pencil.
  - The line under the name: "Joined Thu, May 15, 2025 · Owner of Test Owner". Joined is
    the earliest of the guest record, the login and the broker record; "Owner of" and
    "Manages" link to the owner face. (The old "Booked online" is gone.)
  - On the right: the gold **New trip for Maria** (guests who aren't deactivated; full
    width on a phone) and ⋯: a login's, or, since 2026-11-06, a guest or broker record's
    with no login (below). The row only shows when it has a
    button. The middle stays empty on purpose: no headline numbers.
  - Along the bottom, the contact band (`ContactLine`): email and phone copy on click,
    hidden when there's neither. A deactivated login's "They can't sign in" line comes
    under it.
- **Body:** two columns, 7/5, the right one staying in view from xl and coming first on a
  phone.
  - **Left, each only when it applies:**
    1. **Details:** Name (the pencil for the name; a viewer who can't edit sees no Name
       row), Email and Phone with their Verified chips, More about them, then the
       read-only **First contact**: "Booked on the website", "Signed up on the
       website", "Asked about a trip", "Added by staff", "Imported with X" or "From the
       old app". A guest with a login has the login's email on the Email row (their
       email follows it once confirmed, SCHEMA-REVIEW 4.5): its pencil changes the
       email they sign in with, Login details' Signs in with says "Same as their
       email", and an amber line says where trip emails go while that's elsewhere.
       A guest's **Broker** row comes after Phone (2026-11-05): "KOS", or "Client of
       Coastline Concierge", with a muted line when that broker can't take work now
       ("… so their new trips and leads come to KOS"). Admins read it. A super
       admin's ⋯ on the row has **Move to another broker…** ("Move to a broker…" for
       KOS's guest), a dialog that picks among the brokers who take clients now, and,
       red and last after a line, **Unlink**, which asks first. Both say the guest's
       trips and leads so far don't move; new ones follow the link.
    2. **Login details:** first the **Access** row ("Super admin", "Admin", "Broker" or
       "No admin or broker access"), whose pencil opens the admin, super admin
       and broker checklist in the row with Save and Cancel (only for a super admin,
       `team:manage`; Super admin ticks Admin too; Admin and Broker together is refused:
       "Admins don't earn commission: pick Admin or Broker, not both."); then Signs in
       with, and How they sign in. No Joined row; the header says it.
       Someone else's staff or broker login is read-only except for a super admin, and
       since 2026-12-21 the login of someone on an owner's team is read-only for staff
       without `owner:members` (admins have it, so nothing changes for them;
       `loginLockedFor`). The email they sign in with has a pencil only for staff with
       `user:set-email` (admins), since a new email and a password link take a login over.
       Never on your own page (since 2026-12-22, super admins included): the Email or
       Signs in with row is read-only, with "Change your own email in Account settings,
       with a code." under it (Account settings links to `/profile/settings#personal`).
       Your own name and phone are edited there as before. The server refuses a change
       to your own email with "Change your own email in Account settings, where it's
       confirmed with a code."
    3. **Broker** (since 2026-11-06), on an outside broker's page, wherever their page is
       (their guest record's when they have one):
       - **Rate** and **Zelle**: a super admin's pencils (the rate's hint: "Of what KOS
         keeps. A booked trip keeps the rate it was booked at."); an admin reads them,
         with "A super admin sets broker rates." Saving logs the change on the broker's
         Activity, and Mark paid then names that Zelle.
       - **Owed** (with "$X locked · $Y estimate"), **Paid this year** and **Clients**
         (a count; the list is the Clients tab), worked out the way Money > Commissions
         and the broker's Earnings do. The aside links to Commissions, where Mark paid
         stays.
       - Rate, Zelle, Owed and Paid this year need `commission:view-all` (admins);
         without it the panel shows only Clients (since 2026-12-21).
       - A record that can't earn (the team's, an admin's) gets one line, "Doesn't earn:
         on the KOS team". A former broker (the role taken away) still owed something or
         paid this year keeps the panel read-only, under "No longer a broker". A broker
         record with no login keeps its name, email, phone and notes on Details, and has
         no panel.
    4. **Consent**: Marketing email, Marketing SMS (since 2026-12-24) and Trip SMS,
       read-only but for Unsubscribe in the first two rows' ⋯ (since 2026-12-23; the KOS team,
       not brokers). Each row says Subscribed or Agreed, since when and from which form;
       Unsubscribed and when; or Not sent and why
    5. **Captain details** (the Usual trip pay row is KOS's economics: hidden without
       `trip:view-economics`, read-only without `trip:edit` too; since 2026-12-21)
    6. **Crew notes**
  - **Right: one Activity panel** with pills **Activity · Trips N · Next 30 days N ·
    Assigned N · Clients N**, each only when it applies (a plain "Activity" title when it's alone).
    Activity holds only the money the viewer may see: without `commission:view-all`, no
    broker rate or Zelle changes (since 2026-12-21, `timelineForViewer`).
    Clients (since 2026-11-06) lists a broker's clients by name, each with their trips
    with the broker and the next one; it opens the client's page.
    Trips follows the guest rule (open leads first, then trips, then closed leads, with
    "All N" linking to the Trips list); Next 30 days is for captains and crew, Assigned
    for staff, each only when it has rows. It opens on Activity unless Activity is empty
    and another pill has rows. From large screens it's at most one screen tall and
    scrolls inside.
- **The ⋯ menus** (since 2026-11-06; destructive items red, after a line, Delete last):
  - **A login's:** the password email that fits, Make a captain, Make crew, Reactivate;
    then **Stop being a captain**, **Stop being crew**, Deactivate and **Delete
    permanently**.
  - **Stop being a captain / Stop being crew** (admins, super admins and Operations,
    only where they may make captains and crew: 3.5): the dialog
    lists the upcoming trips they're on (open trips, Requested to Confirmed, not hidden
    until paid, not started, the boat still on it) and warns that saving takes them off.
    Saving takes them off those trips (a captain is told, as when staff take a captain
    off, and each trip then needs a captain), sets their captain or crew profile
    Inactive with the license and notes kept, removes the role and logs it. The toast
    names the trips. Make a captain or Make crew shows again, and works.
  - **Deactivate** on a broker's login lists their open trips, which stay assigned to
    them; reassigning is the team's, from each trip.
  - **Delete** shows only when nothing would be lost: a guest record with no trips or
    leads (hidden ones too), no emails or texts sent, no unsubscribe or STOP, no yes to
    texts, not on an owner's team (since 2026-12-23 being on the mailing list doesn't stop
    it). A broker's client
    is a super admin's to delete ("They're Coastline Concierge's client: a super admin
    can delete them.", said to an admin in Delete's place in the ⋯, as "They're on an
    owner's team: remove them there first." is). A guest with a login goes with the
    login, in the same save, and a login's empty
    broker record goes with it; a broker record with commissions or clients keeps the
    login. A staff or broker login is a super admin's; never your own. Each delete is
    logged once, on whoever did it, with the name only (`person.deleted`); no Activity
    panel shows it yet.
  - **A guest record with no login:** Delete guest. **A broker record with no login**
    (super admins): Reactivate, or Deactivate (marked deactivated; anything owed stays
    payable; adding them again through Add person > Broker reactivates it), and Delete
    broker while it has no commissions and no clients.
- **Who changes what:** admin access is Settings > Workspace members (the Access row
  shows the level's badge and "Workspace member" and, for a super admin, links there with
  **Change access**); Broker is the Access row's one on/off card (a login is a workspace member or
  a broker, not both; a
  deactivated login's Broker can only be turned off); captain and crew the ⋯
  menu, Stop included; an owner's team the owner face's Team block; a guest's broker the
  Broker row's ⋯ (super admins); a broker's rate and Zelle the **Broker** panel (super
  admins; since 2026-11-06). A broker record with no login keeps its name, email, phone
  and notes on Details.
- **Gone from the page:** the old Commission panel (the Broker panel took its place on
  2026-11-06), the Email and Call pills, the chip
  pencil, "Booked online", the separate Trips, Next 30 days and Assigned panels (now
  pills), and the narrow-page layout for people with little work.

### 9.8 The boat page, `/admin/boats/[id]`
**Purpose:** the whole boat (owner, money, calendar, listing) on one page, each row saving
itself. Its calendar, rates and listing blocks are the same components the owner portal
uses.

**Header** (over the boat photo)
- "Kismet", with chips Live, Asks owner.
- One line: "Owner **Bayview Marine LLC** (Change) · Paid by direct deposit · Listing run
  by KOS".
- Two chips: **Booked this year $31,400** · **KOS keeps this year $4,620** (only for
  staff who see KOS's economics, `trip:view-economics`; since 2026-12-21).
- Actions: gold **New trip on this boat**, glass **Public page**, ⋯ (Hide, Delete).

**Blocks, in order**
1. **To go live** (only while the boat isn't live): at least 5 photos, a rate with a net,
   a region, where it leaves from, insurance. Each item is an inline action. A boat can't
   be turned on without its region and where it leaves from.
2. **Calendar:** the month grid for November. The Sat Nov 7 trip is gold, the Sat Nov 28
   hold dashed ("Owner asked"), Fri Nov 20 hatched ("Owner using it"). Click or drag days
   to block them. Under it: Connected calendars and the export feed link.
3. **Rates and money**
   - "Margin 15% (on the owner's net)", editable. Changing it previews the new guest
     prices before you save.
   - Rows:

     | Length | Owner's net | Guest price | Margin | Bookable |
     |---|---:|---:|---:|---|
     | 2 hours | $1,300 | $1,495 | $195 | Yes |
     | 3 hours | $1,800 | $2,070 | $270 | Yes |
     | 4 hours | $2,400 | $2,760 | $360 | Yes |
     | 6 hours | $3,300 | $3,795 | $495 | Yes |
     | 8 hours | $4,200 | $4,830 | $630 | Yes |

   - A guest price set by hand shows "Set by hand".
   - Cleaning fee row: $150.
   - For a boat with no nets: **Fill nets from guest prices**. It suggests guest price ÷
     (1 + margin), rounded down to $5, for every rate, in one confirm. 544 of 548 rates
     need this.
4. **Booking rules** (rows): region Miami · up to 12 guests · minimum 2 hours · notice 24
   hours · turnaround 1 hour · hours 8 AM–9 PM · Instant Book Off. (Owner approval was
   a row here until 2026-11-10: every booking asks the owner now.) A new region takes the
   boat's open trips with it, and never re-times one. It's refused, saying what to sort
   out first, when a trip has another boat on it, or when a trip or a block would read a
   different hour there.
5. **Listing:** photo strip, specs, features, description, in glass row editing. Staff
   also get:
   - **Leaves from**, which fills the map point too. An amber line says when it names
     another region, or the point is far from that region's other boats; it still saves.
   - **Boarding details** and **Parking** (500 characters each). A guest reads them with
     their booked trip and in its details email, never on the public boat page.
6. **Trips:** the next 5, with "All trips" linking to Trips filtered by this boat.
7. **Insurance:** ends Dec 1, 2026 (amber within 45 days), with the document.

**The Set owner sheet** (from Change, or + → New owner): pick an existing owner, or
create one. It asks for:
- name, email and phone
- how they're paid (direct deposit or Zelle), optional since 2026-11-09 (Luke's D1:
  basic details first); Zelle still needs its contact
- **Send invite** (on), shown once an email is typed
- the suggested nets for each rate

**New owner** (Add person, the + menu, the New boat form's owner picker) asks for the
same basic details: name, type, contact email and phone, Zelle (optional) and notes.
Since 2026-11-09 **Send invite** (on) shows once an email is typed, and the owner is
invited straight away. A new owner has nobody in its Owner role, so its contact gets its
pay: giving it a contact email or phone needs `owner:members` (admins), here and in the
Set owner sheet, and the Zelle typed is saved only for staff with `payout:view` (since
2026-12-21).

One save moves the boat with `correctBoatOwner` or `changeBoatOwner`, sets the nets and
sends the invite. Moving the boat to another owner, a sale or "Filed under the wrong
owner", a new owner included, needs `owner:move-boats` (admins and super admins, as
before; since 2026-12-21 for every move, whatever its trips carry): anyone else gets no
pencil, and a save is refused before anything is saved.
The invite makes them the Owner, so it needs `owner:members` (admins), checked before
anything is saved (since 2026-12-21).

**Money by permission** (since 2026-12-21, BUSINESS-RULES 13.7). Admins see and change
everything above. Staff without `trip:view-economics` see the guest prices and the
cleaning fee, but no margin, owner's nets, Margin column, add-on costs or the owner's
"Paid by" (that needs `payout:view`); "Can't be quoted" and To go live still count a net
they can't see. Changing the rates, the margin, the cleaning fee and add-on costs
(here, in the Set owner sheet's nets, and in Settings > Add-ons' cost and vendor) needs
`boat:edit-rates` and the economics: without them there's no rates pencil or Fill nets,
the cleaning fee is read-only, the cost fields aren't shown, and a save keeps the money
as it was. An add-on's guest price is the rate card too (since 2026-12-21): the
catalog's suggested price, a boat's own price and "Included at no charge" change only
with `boat:edit-rates`. Without it they show but can't be changed, a save keeps them,
and a new add-on or a newly offered one starts with the catalog's price, charged (a new
catalog add-on with none, for an admin to price).

**States**
- An owner's boat with a rate that has no net: an amber "Can't be quoted" chip on the
  row.
- A calendar not syncing: "Boatsetter calendar hasn't synced since Tue" with Retry.
- Each block saves on its own and shows its error on the row.

**Mobile:** the calendar becomes a week strip with tap-to-block; the rates become one
card per length.

### 9.9 Money, `/admin/money`
**Purpose:** every dollar coming in or going out that someone has to act on, and the
month's picture.

**Regions:** a list page with pill tabs that carry their totals: **To collect $9,804 · To
pay $1,850 · Commissions $311.92 · Financials**. Each tab loads, and shows, only for
staff who hold its permission (To collect `trip:view-all`, To pay `payout:view`,
Commissions `commission:view-all`, Financials `trip:view-economics` too; since
2026-12-21): a missing one leaves its tab out, and its address reads "This part of Money
isn't open to you." Admins see all four.

**To collect**
- Groups: Overdue (red), Due this week, Later, Bank payments clearing, Paid but the dates
  were taken.
- **Bank payments clearing** holds a balance that a bank payment on its way covers: not
  overdue, no reminders, no link to send. If the payment fails, it's owed again. Its
  rows aren't in the tab's total (2026-12-29): that total is what is still to collect.
  A balance only partly covered stays in its group, and in the total, at its whole
  amount, with a "$500.00 clearing" chip and neither Send link nor Copy pay link until
  the bank payment lands (2026-12-30).
- Rows: trip · guest · due · amount left · last reminder, with **Send link** and **Record
  payment**.
- Sample: "KOS-1038 · Ben Carter · overdue 2 days · $1,804.22 · reminder sent Nov 3".

**To pay** (admins; Mark sent and Release are a super admin's, and an admin reads "A super
admin sends it" or "A super admin releases it" in their place), each group only when it
has rows. The pill's total is what's to send by hand plus what's to release:
1. **Send by Zelle** (no API, so a person sends it): "Harbor Line Charters · KOS-1036
   ended Wed Nov 4 · $1,850.00 · Zelle (305) 555-0142 (copy)" → **Mark sent** (date and
   reference; it sends `owner.paid`). Zelle refunds to guests land here too. A Zelle no
   super admin approved has **Approve their Zelle** (the owner face) in its place.
2. **To release** (B37): direct deposit for a trip that's over, and what's held in a
   Zelle owner's Stripe balance (their Zelle row sends the rest), longest waiting first:
   "Bayview Marine LLC · KOS-1042 ended Sat Nov 7 · $2,400.00 · Direct deposit •••4421" →
   **Release** (a confirm: "It goes to their bank •••4421 on the next morning's run"). A
   bank no super admin approved has **Approve their bank** in its place.
3. **Released:** "Bayview Marine LLC · KOS-1042 · $2,400.00 · releases Sun Nov 8 ·
   •••4421". No button. Direct deposit for trips not over yet isn't listed.
4. **Waiting on a decision:** "Northshore Boat Co. · KOS-1031 cancelled Nov 2 ·
   suggested $480.00" → **Use $480** or **Set**.
5. **Problems:**
   - "Stripe balance is $1,200 short for Sunday's direct deposits ($5,500 due, $4,300
     available)": what the next run tops up for released pay → **Open Stripe**
   - "Payout to Palm Key Yachts failed: the bank returned it" → **Open owner**

**Commissions**
- Grouped by broker:
  - "Coastline Concierge · Outside · 10% · owed $333.81 (KOS-1042, payable Sun Nov 8) ·
    paid this year $1,140" → **Mark paid** (Zelle). A line from before 0099 reads "at 20%
    of what KOS keeps".
- Each trip line shows Estimate, Owed or Paid.
- A line is payable from midnight on the team's clock, wherever the trip was.
- **Payroll** lists a team record's older commissions, paid through payroll. The team
  earns nothing new. A past month keeps its paid lines, last year's too.
- Empty: "No commissions yet. When a trip assigned to a broker is booked, their
  commission shows here."
- **Broker rates** (built 2026-10-30; read-only since 2026-11-06, when the rate moved to
  the broker's Broker panel). The tab is two columns, 8/4, with this panel on the right
  (an `<aside>`, anchor `#broker-rates`); on a phone it comes after payroll and the
  broker panels.
  - It lists the brokers who can earn (an outside broker who signs in, and isn't an
    admin), A to Z, those with no commission yet too, and an older record with no login
    while it's still owed something ("No login · Doesn't earn"). Team and admin records
    aren't listed, nor a deactivated record.
  - One row each: the name, then "10% · Paid by Zelle", or "No rate set · No commission
    until it has one". The row opens the broker's page; the aside reads "Set on their
    page".
  - Mark paid is a super admin's (`commission:manage`): an admin reads "Payable now"
    instead. With no brokers: "No brokers yet. Add one from Directory: + then Broker."
  - The rates load on their own, with their own Retry, so a failure doesn't hide the
    board.

**Financials** (2026-11-18; it replaced Report, which showed one month's statement)
- **Month · Year · All time**, with arrows, and **All regions** or one (when there's more
  than one to pick from, as on the Dashboard, 9.1).
- **The statement** for the trips sailing in the period: Guest pays $38,400 → Owner share
  −$27,150 → Captains and costs −$5,290 → **KOS keeps $5,960** → Commissions −$420 →
  Stripe fees −$610 → **KOS net $4,930**. **Owners' boats** and **KOS fleet** beside All
  trips when the period has both. Then **By trip** (a month), **By month** (a year) or
  **By year** (all time).
- **Company** (super admins, all regions): other income and overhead by category, and
  **Company take** = KOS net + other income − overhead. Add, remove (a one-off) and
  change or end (a monthly amount) in place.
- **Money in** (by the day it moved), **Booked** by source (not linked: Trips can't list
  by the day booked), **Commissions by broker** (earned on the period's trips, paid in
  it), **Boats** (not for all time). All follow the region picked.
- **Right now:** guests owe, paid for trips still to sail, already sent to their owners,
  **should be on hand**; then **Owed to owners**. Both are every region's, so they show
  only under All regions.
- A line "N trips are being recalculated" when some trips' figures are behind
  (ARCHITECTURE section 2).
- **Export CSV** for the accountant, for the period.

**States:** "Nothing to collect." · "Nothing to send by Zelle today. Direct deposits run
each morning on their own." Loading and errors per tab.

**Mobile:** one card per row with the amount on the right and the button full width
underneath. Financials' statement becomes a stacked list.

### 9.10 Owner Overview, `/owner`, with requests to confirm
**Purpose:** what's waiting on me, and what's next. Time first, no money stats.

**Regions:** the glass `OwnerHeader` with the tabs on top. Then the hero over the owner's
boat photo, then one column (max width 3xl).

**Blocks, in order**
1. **Hero:** "Next charter · **Sat Nov 7 · 10:00 AM–2:00 PM EST · Kismet**", with two
   chips: **Charters, next 90 days 6** · **Open weekend days, next 4 weeks 3**.
2. **Waiting on you** (only when there are requests). One card each:
   - the boat photo, "Sat Nov 28 · 11:00 AM–3:00 PM EST", "Maria Lopez · 8 guests ·
     Anniversary", her email and phone (tap to write or call), Miami Beach Marina
   - "Not booked yet: the guest hasn't paid", or once they have, "The guest has paid.
     KOS confirms the booking once you say yes." (since 2026-11-10)
   - "**You'd earn $2,400**" (Owner role only), and "Trip price $3,100" (A2)
   - "**Answer by tomorrow 2:15 PM EST**", red in the last hour
   - a gold **Yes, I can** and a glass **Can't do it** (which opens the reason chips and
     the "Block these dates" tick; not on a booked charter, which keeps its dates)
3. **Coming up:** "Sat Nov 7 · 10:00 AM–2:00 PM EST · Kismet · 10 guests · Birthday ·
   Confirmed · Capt. Dan", then 3 rows. Each opens the charter page.
4. **Needs attention** (only with items): "Kismet's insurance ends Dec 1 · Upload the new
   policy".
5. **4-week outlook:** boats × 28 days. Booked days gold, held dashed, blocked hatched.
   Tap an open day to block it. A day that's already over where the boat is can't be
   blocked, and isn't counted as open.

**States**
- A request answered by KOS meanwhile: the card collapses to "KOS confirmed this for
  you", then leaves.
- A brand-new owner: "Your first charter will show here", plus the Set up payouts row.

**Mobile:** the primary target. The request cards come first, full width, with Yes and
Can't do it as fat pill buttons side by side. The outlook scrolls sideways. The tabs stay
on top.

### 9.11 Owner charter page, `/owner/charters/[tripBoatId]`, and the answer link, `/o/[token]`
**Purpose:** everything an owner needs about one charter, and the place they answer. One
component, two frames.

**Header**
- The boat photo, then "KOS-1055" above "Sat Nov 28 · 11:00 AM–3:00 PM EST".
- "Add to calendar" (.ics).

**Blocks, in order**
1. **Status line,** one sentence:
   - "Waiting on your answer · by Fri 2:15 PM EST", with **Yes, I can** / **Can't do it**
   - "The guest paid · waiting on your answer · by Fri 2:15 PM EST" (asked after payment,
     since 2026-11-10)
   - "Booked: the guest paid the deposit"
   - "Confirmed: guest paid, captain assigned"
   - "Done"
   - "Cancelled Nov 2 · KOS is settling your share"
2. **The charter:** boat, time, dock or pickup, guests, occasion, the KOS captain's first
   name, notes for the boat.
2a. **The guest** (A2, Owners and Managers): name, email and phone (tap to write or call),
   and the trip price. On the answer link: the first name only, with "Their email and
   phone, and the trip price, are in the owner portal."
3. **Your earnings** (Owner role): "**You earn $2,400** = 4 hours at your $2,400 net, set
   when booked on Nov 5", plus the payout word and its sentence (8.7).
4. **What happened:** owner-safe lines only, in the order they happened, for example "KOS
   asked you · Nov 5", "You said yes · Nov 5", "Booked · Nov 6", "Time changed to Sat,
   Nov 28 · 12:00 PM–4:00 PM EST", "Paid".
5. **Problem with this charter? Tell KOS:** logs an event and alerts the assigned person.
   The answer link takes 5 notes in 10 minutes.

**Answer mode** (`/o/[token]`, no login)
- The same page without the tabs, mobile first, with big buttons.
- Can't do it shows the reason chips (Booked elsewhere · Using it myself · Maintenance ·
  Not at this price · Other). "Block these dates on my calendar" is ticked for the first
  three.
- After answering:
  - "Thanks. KOS will take it from here."
  - **"Text me future requests"**, a checkbox that sets `sms_consent_at`
  - "See all your charters" (sign in, or set up a login)
- **States:**
  - Already answered: "Ana at KOS recorded your yes at 3:10 PM EST."
  - Past the deadline: "The answer window has passed." A yes is still allowed while the
    date is free.
  - Changed: "This charter changed. Here's the new request."
  - Bad link: a 404 with KOS's phone number.

### 9.12 Owner Earnings, `/owner/earnings`
**Purpose:** what I've been paid, what's coming, and why each amount is what it is.

**Blocks, in order**
1. **How you're paid:** at the top until it's set up ("Set up direct deposit", or "Use
   Zelle"); then at the bottom, showing "Direct deposit •••4421 · Open Stripe". "KOS pays
   you for each charter once it releases it after the trip, and emails you when it goes
   out." A new or changed Zelle or bank reads "Waiting for KOS to approve this Zelle.
   Nothing is sent to it until then." (B39)
2. **One big number:** "Next payout **$2,400** · Sun Nov 8", counting only charters KOS
   has released (B37); with none, "Nothing to pay out yet · Each charter is paid once KOS
   releases it." (no longer "the day after each charter"). Then chips: **Paid in 2026
   $18,600** · **Booked ahead $9,600**.
3. **Chart:** 11 months back and 3 ahead, with future months in the info color.
4. **By boat.**
5. **Statement by month.** Rows: date · boat · ref · amount · one payout-word chip with
   its sentence under it.

   | Date | Boat | Ref | Amount | State |
   |---|---|---|---:|---|
   | Nov 7 | Kismet | KOS-1042 | $2,400 | Upcoming · "Paid to your bank once KOS releases it, after the charter." |
   | Oct 24 | Kismet | KOS-1031 | $2,400 | Paid · "Oct 25 · direct deposit •••4421" |
   | Oct 10 | Kismet | KOS-1024 | $1,800 | On hold · "The charter was cancelled. KOS is settling your share and will email you." |

6. **Download a monthly statement:** the same content as the email. A month is offered
   once it's over where every one of their boats is.

**States:** "No charters yet. Your first earnings will show here."

**Mobile:** the chips stack, the chart becomes a 6-month bar strip, and statement rows
become cards.

### 9.13 Not mocked, but specified
- **Broker portal:** the same Trips, Calendar and trip page components (section 5).
- **Settings:** a left rail (3.3), each section a list of rows edited in place.
- **Marketing** (since 2026-12-22): the same left rail (3.3) with Campaigns, Mailing list
  and Blog, each the page it was under Settings, and Calendar and Offers (2026-12-23).
- **New boat sheet:** name, owner (required, no default), region, category, guests, and
  the first rate's net. It lands on the boat page.
- **Signing in** (2026-11-06) opens the person's own portal: admins and super admins the
  admin, brokers the broker portal, owners and Managers the owner portal (admin first,
  then broker, then owner). The broker and owner portals send someone who isn't theirs
  to their own area; the admin shows the 403 page, with a button to it. Every portal's
  account menu has Your profile, except Open as owner's (ARCHITECTURE section 9,
  Signing in).

---

## 10. Automation

### 10.1 What runs, and what's new

| # | Trigger | Action | Who's told | Status |
|---|---|---|---|---|
| 1 | Website, contact or term-charter form | Lead and customer; "we got your question" | Guest; team alert | Built |
| 2 | Marketplace email | Parsed into a lead; **assigned to the admin who last worked that customer** (a marketplace's lead is KOS's, never a broker's) | Assignee | Built + **New** (assign) |
| 3 | Lead or request unanswered 20 hours | Reply-due alert and a Needs you row | Assigned person or admins | Built |
| 4 | Staff press Reply | Email or text sent; lead claimed, marked Replied, `first_replied_at` set; the alert stops | Guest | **New** |
| 5 | Lead with no activity for 21 days, or its date passed | Closed, reason "no answer" | Timeline | **New** |
| 6 | Request to book | Requested trip priced from rates; guest page with Pay locked; **owner asked** on an Ask boat with a net | Guest, owner, team | Request built; **ask New** |
| 7 | Staff press "Ask {owner} and send" | Owner asked by email and text; date held (`QUOTE_HOLD` to the deadline + 2 hours) | Owner | **New** |
| 8 | Halfway through the owner's window | `owner.confirm_reminder` (texts only 8 AM–9 PM) | Owner | **New** |
| 9 | A short-notice ask (7.4) | Email and text at once; bell row and alert with the phone | Owner; assigned person and admins | **New** |
| 10 | Owner says yes (link, portal, or staff for them) | On a website request: Requested → Quoted; quote hold; **trip link sent to the guest**. On a booked trip: the OK that confirms it, with a captain | Guest; timeline | **New** |
| 11 | Owner says no | Hold released; block added (by reason, untickable); Needs you row and email; `guest.request_declined` on website requests; after 4 working hours, to all admins | Assigned person; guest | **New** |
| 12 | The owner's deadline passes | Needs you and bell row with Call, Answer for, Ask again, Offer another boat; hold kept 2 more hours | Assigned person and admins | **New** |
| 13 | A Requested trip's hold expires | Released by the sweeper; "No answer from Bayview; date released" | Timeline | Sweep built; **wording New** |
| 14 | A late yes by link | Retakes the date if it's free; otherwise "date taken" and a staff alert | Owner; assigned person | **New** |
| 15 | A trip is Reserved | Every owner's boat that hasn't answered is asked; an owner who said yes, or whose ask is still running, gets `owner.new_booking` (the second still has to answer); a KOS fleet boat waits on staff's call. Nothing is recorded on its own (2026-11-10) | Owner; assigned person | **New** |
| 16 | A booked trip's time, length, boat or owner pay changes | OK cleared; **owner asked again**; `guest.trip_rescheduled`; captain told | Owner, guest, captain | Clear built (time, boat); **rest New** |
| 17 | Trip cancelled or a boat dropped | `owner.trip_cancelled`; owner pay waits for a decision, with the suggestion | Owner; admins | Decision built; **notice New** |
| 18 | Quote hold ends in 12 hours, unpaid | `guest.hold_ending`; a Needs you row with **Nudge** | Guest; assigned person | **New** |
| 19 | Quote hold runs out after the owner said yes | `owner.date_released` (email) | Owner | **New** |
| 20 | Every 15 minutes | Expired holds and past busy rows swept | — | Built |
| 21 | Stale checkout | Asked of Stripe; fulfilled or expired (the trip's timeline then says "Checkout closed without a payment: $519.95") | — | Built |
| 22 | Guest pays by card (bank debit is off since 2026-12-26, rule 8.3) | Reserved, receipt, team alert, owner share set aside, **then `confirmIfReady`** | Guest, team | Built; the confirm call fixed in wave 0 |
| 23 | Staff record Zelle, cash or check | Reserved, receipt, account invite | Guest | Built |
| 24 | Paid, owner's OK and a captain on every boat | Confirmed; `guest.trip_confirmed` | Guest | Built (fires from payment too, since wave 0) |
| 25 | Captain assigned or changed; the day before | `captain.trip_assigned` with the trip sheet and .ics; `captain.trip_tomorrow` | Captain | **New** |
| 26 | Reserved, 48 hours out, not confirmed | Alert (now mostly a missing captain) | Assigned person | Built |
| 27 | Balance due in 3 days, on the day, overdue | Reminders with the link, none while a bank payment that covers it is clearing (one that covers part: no Pay button); overdue → a Needs you row that opens the trip, where the gold button is **Send the pay link** (not while a bank payment is clearing) | Guest; assigned person | Built + **New** (button) |
| 28 | 48 hours before; 1–3 days after | Trip details; thank-you and review | Guest | Built |
| 28a | An hour after someone makes their own account, while it's switched on (rule 14.6) | Welcome email, with an offer's code if one is picked | New account | Built 2026-12-23 |
| 29 | Every boat on the trip has ended | Completed | — | Built |
| 30 | Requested or Quoted, start passed, nothing paid | Lost ("no answer"); a paid one is flagged | Team | Built |
| 31 | The local day after the trip, once a super admin released it (B37) to an approved bank (B39) | Direct deposit released; `owner.paid`. Until then a Money > To release row and a Needs you row ("Release {owner}'s $2,400.00", **Release**); a bank changed after the Release holds it and the team hears why | Owner; super admins | Built; local date fixed in wave 0 (8.6); Release since Batch 9 |
| 32 | The local day after the trip, Zelle owner | A Money > To pay row and one rolled-up Needs you row (**Approve their Zelle** first while it isn't) | Admins | **New** |
| 33 | Daily, before the payout run | "Stripe balance short for tomorrow's releases" | Admins (bell) | **New** |
| 34 | Trip Reserved; price, refund or cost changes until Completed; a new assignee | Commission row (`BROUGHT`) for the broker the trip is assigned to, at their % of the trip price (B42; rows from before 0099 keep KOS keeps), recomputed; locked at Completed | Broker (Earnings) | **New** |
| 35 | The day after a Completed trip, on the team's clock | Commission payable in Money > Commissions, by Zelle | Admins; broker | **New** |
| 36 | An owner with a charter ahead and no payout method | Nudge email and an Overview item | Owner | **New** |
| 36a | An owner's Zelle or bank is new or changed (B39) | A Needs you row, "Approve {owner}'s payout details" (Now), until a super admin approves it; an Owner's own change also emails the team and every Owner (`owner.payout_details_changed`, which now says payouts wait for KOS's check) | Super admins; owner | Batch 9 |
| 37 | Days 1–3 of the month, once last month is over in every active region | Owner statements | Owner | Built |
| 38 | Daily | Stripe reconcile; insurance reminders 30 days ahead | Team; owner | Built |
| 39 | Hourly | iCal import and clash alerts; **owners connect their own** | Team; owner | Built + **New** |
| 40 | Hourly; webhooks | The mailing list kept up to date in Resend (everyone who gets marketing email, since 2026-12-23); STOP and unsubscribe, **owners included** (`sms_opted_out_at`) | — | Built + **New** |
| 41 | A message fails 5 times | Bell item: "Text to Bayview failed: call them" | Assigned person | Retries built; **bell New** |
| 42 | A job step fails, or hasn't logged a `job_run` in twice its interval | Bell item for admins: "Owner payouts didn't run yesterday" | Admins | **New** |
| 43 | A broker adds a trip or a lead | Team alert: "New trip from {broker}", or the new-lead alert with Added by | Team, never the broker | Built (2026-11-05) |
| 44 | A Scheduled blog post's publish date comes (checked every 15 minutes) | Published on the site | — | Built (2026-12-25) |

### 10.2 How staff see that it ran
- Every automatic step writes an `event` row with actor `CRON`, `SYSTEM`, `STRIPE` or
  `OWNER`. It shows on the trip's timeline with an **Auto** or **Owner** chip:
  - "Auto · Asked Bayview by text and email · answer by 6:00 PM"
  - "Owner · Bayview said yes by link"
  - "Auto · Quote sent to Maria by email"
- Messages show their delivery state.

### 10.3 How staff see that it failed
- In the bell (the Now group), and nowhere else:
  - a message that has used up its retries
  - a failed or reversed payout
  - an owner who didn't answer or said no
  - a job step that errored or didn't run
- Settings > Automations lists each job's last run, for when you're curious. Nobody has
  to watch it.

### 10.4 Left manual on purpose
- **Refunds and the cancellation policy:** staff decide (rule 9.1; you chose this on Oct
  22).
- **Cancelling for non-payment:** staff decide (rule 8.1).
- **Sending Zelle:** there's no API. The app lists what to send and records it in one
  click.
- **Matching a Zelle deposit to its trip:** search by amount helps.

### 10.5 Later
- Guest replies threaded back into the timeline.
- Round-robin lead assignment.
- Charging a saved card on the due date (needs `setup_future_usage`).
- A captain view with check-in.
- The QuickBooks export.
- Stripe payouts for outside brokers.
- Card holds on requests.

### 10.6 Prove it before calling it done
_Done in wave 0, except the live test, which waits for the clock (13.1)._

`job_run` and `stripe_event` were both 0 on the `dev` database, so **no automation
had ever run against this data**. Vercel runs crons only on production deployments.
- Call each `/api/cron/[job]` by hand with the secret: tick, daily, calendar-sync,
  marketing-sync, owner-payouts.
- Send Stripe test events to the webhook.
- Check that `job_run`, `stripe_event`, `message` and the trip timelines fill in.
- **The live test:** trip 1005, Wed Oct 28, the one trip on a real owner's boat. It has
  no owner OK, so the not-confirmed alert (#26) and the payout run (#31) should both
  fire. After Oct 28, use a test trip set up the same way.

---

## 11. KOS on its own platform

### 11.1 The recommendation
**Don't run KOS as another owner paid through Stripe Connect.** Run KOS's boats on one
owner record, the **KOS fleet**, with the same screens as every owner, and keep its share
in KOS's own balance.

- **KOS isn't a tenant on its own marketplace.** It's the seller of every trip (rule
  1.2). It sets the prices, supplies the captains and decides the refunds. The guest's
  contract and card charge are with KOS either way.
- **Paying itself through Connect would add, for money that never changes hands:**
  - $2 per account per month, and 0.25% + 25¢ per payout (about $450 a year at
    illustrative volume)
  - KOS's own cash held until the day after each trip
  - a transfer and a reversal on every refund or cancel (the most bug-prone part of the
    payout engine)
  - possibly a 1099 issued to itself
- **It isn't "just a listing platform".** The platform is concierge first (rule 1.3).
  Splitting it from KOS operations would mean two apps for the same staff. Revisit that
  only if other charter companies will sell directly on it.

**The real problem isn't KOS's 2 boats. It's the data.** 223 of 224 boats sit on the
house account. That record means two things: "KOS owns this boat" (2 boats) and "the
owner isn't set up yet" (~221). Splitting those is what makes owner pay, owner
confirmation, payouts and commissions real.

### 11.2 What to do
1. **Find out who holds title to the 2 boats.**
   - Kings of the Sea Management LLC: they go on the KOS fleet record.
   - Luke personally, or another LLC: that's a related owner. Give it a normal owner
     record, paid by direct deposit like anyone else. No code change.
2. **Rename the house account "KOS fleet"** and keep only those boats on it. The
   rename is done (wave 0, `0090_kos-fleet`); the boats move with step 3.
3. **Move every other boat to its real owner** with the Set owner sheet (9.8), filling in
   the nets as you go (an admin or super admin: a correction from KOS fleet needs
   `owner:move-boats`). Owner records need no login. (Ask or Pre-approved was chosen here
   too until 2026-11-10; every booking asks the owner now.)
4. **Make the owner a required choice on New boat.** Remove the KOS Yachts default
   (`admin-create-edit-boat-form/index.tsx`). Done in wave 0.
5. **Decide the fleet share** (open question 5). It decides how broker commission works
   on KOS boats (8.4). Decided: yes, the default.

### 11.3 What it means on screen
| Where | What it shows |
|---|---|
| Directory > Owners | "KOS fleet" pinned first, with a **Kept by KOS** chip. No payout setup, no invite. |
| Boat header | "Owner KOS fleet · Kept by KOS · Listing run by KOS" |
| Money card | The same rows as every trip: "Owner gets · KOS fleet · kept", or "KOS fleet share $2,400 · kept" |
| Owner confirmation | `AUTO` on fleet boats (after the owner move) |
| Money > To pay | Fleet trips never appear |
| Money > Financials | Owners' boats and KOS fleet side by side |
| Owner face | **Open as owner** works on KOS fleet too, so Luke sees the fleet's Overview and Earnings as an owner would. That's the useful part of "running KOS as its own organization", without a second app or a second money flow. |

Staff run KOS boats from admin, not by logging into the owner portal. The admin boat page
uses the same calendar, rates and listing components as the portal.

### 11.4 Questions for the accountant
1. For owners' boats, is KOS's revenue gross (KOS as principal) or net of the owner's
   share (KOS as agent)? What should "Bookings", "KOS keeps" and "KOS net" mean in
   reports and the QuickBooks export?
2. Are payments to owners rent (1099-MISC, $2,000 threshold for 2026) or payments KOS
   settles for them (1099-K over $20,000 and 200 transactions)? Owners paid by Zelle need
   a W-9, which the app doesn't collect yet.
3. If the fleet goes in a separate LLC: is it a disregarded entity or a separate
   taxpayer, how should the operating company pay it, and is a 1099 needed?
4. Florida sales tax: are crewed charters exempt for KOS? Is KOS's deal with each owner
   (KOS supplies the captain) a taxable lease to KOS? What about a lease from a fleet
   LLC? The same for Illinois, Connecticut and Greece (VAT).
5. Where do the fleet's fixed costs go (slip, insurance, upkeep, loans)? QuickBooks
   classes per boat, outside the app?

### 11.5 Questions for the lawyer
1. Should KOS's boats be titled to the operating company or to a separate LLC (one per
   boat, or one for all), for liability and insurance?
2. The owner agreement: KOS operates every trip with its own captains. Is that consistent
   with passengers-for-hire rules (a Certificate of Inspection above six paying
   passengers)?
3. Owners' trust: should the agreement say KOS sells its own boats alongside theirs, with
   a rule against steering guests to KOS boats?
4. If there's a fleet LLC, what agreement does it need with the operating company?
5. KOS stays the seller of record on every trip's terms. Confirm that's the intent, and
   that texting owners needs the same consent and STOP handling as guests.

---

## 12. Data model impact

### 12.1 One migration, `0091_owner_answer`, nine columns
Wave 0 took 0090 (`0090_kos-fleet`, 12.5), so this one is 0091 or later.


| Column | Type and values | Why |
|---|---|---|
| `trip_boat.owner_asked_at` | timestamptz, null | When the latest ask went out. It seeds the link's HMAC, so asking again kills old links, and it's part of the message dedupe key. |
| `trip_boat.owner_answer_due_at` | timestamptz, null; check `> owner_asked_at` | The deadline (7.4). It drives the reminder, the no-answer row and the hold's expiry. |
| `trip_boat.owner_declined_at` | timestamptz, null; check: never set together with `owner_confirmed_at` | A no is a state staff must act on |
| `trip_boat.owner_decline_reason` | text, null: `BOOKED_ELSEWHERE \| OWNER_USE \| MAINTENANCE \| PRICE \| OTHER`; paired with `owner_declined_at` | Picks the block kind, and "Offer another boat" vs "Change pay and ask again" |
| `trip_boat.owner_answered_via` | text, null: `LINK \| PORTAL \| PHONE \| TEXT \| AUTO`; set exactly when there's a yes or a no; `AUTO` only with a yes. Backfill the 2 existing OKs as `PHONE`. | The timeline line ("said yes by link", "Ana recorded it by phone", "KOS fleet"). It replaces the required note; `owner_confirmation_note` becomes optional. |
| `boat.owner_approval` | text, not null, default `ASK`: `ASK \| PRE_APPROVED`; check `NOT instant_book OR owner_approval = 'PRE_APPROVED'`. The migration sets every house boat and every Instant Book boat to `PRE_APPROVED`. **Dropped by 0098 (2026-11-10):** every booking asks the owner. | Lets owners stop being asked, gives Instant Book its meaning, and means nobody is asked until a boat is moved and set to Ask |
| `app_setting.owner_answer_hours` | integer, not null, default 24, check 2–72 | Luke's knob. The 8-hour and 2-hour tiers, the 3-hour cap and quiet hours are code rules in `RULES`. |
| `owner_account.sms_consent_at` | timestamptz, null | Owners must agree to texts; rule 14.1 covers guests only |
| `owner_account.sms_opted_out_at` | timestamptz, null | STOP for owners. The Twilio webhook also looks up owner phones. |

### 12.2 Kept as is
- `owner_confirmed_at` means yes. `owner_confirmed_by_user_id` is whoever answered: an
  owner member (portal), staff (phone or text), or null (link with no login, or AUTO).
- **The answer state is derived, never stored:** Not asked · Asked · No answer (asked,
  not answered, past due) · Yes · No · Auto. So `confirmationGaps` and `confirmIfReady`
  don't change.
- **Commissions** use the existing `commission` and `broker` tables. `BROUGHT` is the
  commission of the outside broker the trip is assigned to (`getCommissionTrip`): the
  guest's broker when the trip was made (`customer.broker_id`, since 0095), until a super
  admin reassigns the trip. Team records (`broker.is_team`) earn nothing; their
  older commissions were paid through payroll. `broker.default_commission_bps` gets a
  UI. A broker record may have no login (`broker.user_id` is nullable), but then it has
  no clients and earns nothing. Since 2026-11-06 no screen makes a team record or one
  with no login (Add person > Broker makes the login with the record); older ones keep
  their history, and one with no login can be deactivated or deleted from its ⋯.
- **People** is a UI union over `customer` joined to `user`, `owner_account` and `broker`. **The
  pipeline** is a union over `inquiry` and `trip`. No new tables.

### 12.3 Code only, no schema
- **The hold while asking:** a `QUOTE_HOLD` on a Requested trip boat. The `busy_time`
  checks already allow it; the sweeper's log line changes (7.5).
- **`OWNER_STAGES`** in `owner-charters.reads.ts` and `trip-views.reads.ts` widens to
  Requested and Quoted trip boats **that this owner has been asked about**
  (`owner_asked_at` set, and the trip boat's owner is this account).
- **The fleet share** (open question 5, decided yes):
  - Allow `owner_pay_cents` on house boats. Lift the `HOUSE_OWNER_PAY` refusal in
    `price-boats.ts`, and change the schema comment "house boats: always null".
  - `suggestedOwnerPayCents` stops returning null for house boats with a net.
  - Statements, payout reads and Money > To pay must still skip the house account.
    `takesTransfers` already does.
- **Payout date:** `autoPayoutDate` and the run's cutoff use the trip's local end date
  (8.6). Built in wave 0.
- **New events:** `trip.owner_asked`, `trip.owner_reminded`, `trip.owner_declined`,
  `trip.owner_no_answer`, `trip.owner_auto_ok`, `trip.captain_notified`,
  `commission.computed`, `commission.paid`.
- **New messages:** `owner.confirm_request`, `owner.confirm_reminder`,
  `owner.new_booking`, `owner.trip_changed` (removed 2026-11-10: a change asks again),
  `owner.trip_cancelled`, `owner.date_released`, `owner.payout_setup`, `guest.request_declined`,
  `guest.hold_ending`, `guest.trip_rescheduled`, `captain.trip_assigned`,
  `captain.trip_tomorrow`. `message.owner_account_id` already exists.
- **New team alert kinds:** `owner_declined`, `owner_no_answer`, `owner_short_notice`,
  `zelle_payout_due`, `stripe_balance_short`, `job_missed`.

### 12.4 Deliberately not added
- **No `OWNER_HOLD` busy kind.** `QUOTE_HOLD` does the job without rewriting the 0085
  checks, `HOLD_KINDS` and the sweeper.
- **No `PAYROLL` broker payout method.** `broker.is_team` already says it.
- No token table (HMAC links), no ask-history table (the history is in `event`), no
  people or lead tables.
- No `AUTHORIZED` payment state and no card holds.
- No messaging-thread tables yet.

### 12.5 Data fixes (no schema)
- **Done in wave 0:** rename the house account to **KOS fleet** (`0090_kos-fleet`).
- Apply Luke's owner list with the Set owner sheet, nets included.
- Trip 1003's $4,500 "paid outside the app" payout sits on a house boat: move the boat
  back to its real owner first, or void it. _Waits for the owner list (13.1)._
- **Done in the data, wave 0:** hide Greece (active, no boats). 0090 turns the region
  off. Since wave 1 the pickers offer only active regions (13.3).
- Give the 7 live boats with no rate a rate, or hide them. _Luke's call (13.1)._

### 12.6 Rules to rewrite in BUSINESS-RULES
- **§5, the Request to book row:** the owner is asked automatically; the guest pays after
  the yes.
- **§6, the Requested row:** it holds the date while the owner is asked.
- **6.3:** the owner answers by link or portal, staff can answer for them, and fleet and
  pre-approved boats are AUTO.
- **6.7:** an owner's no closes as "date not available".
- **10.1:** add "a hold while the owner decides".
- **11.2:** "the local day after the trip", by date.
- **11.4:** owners confirm by link or portal (built).
- **11.5:** Managers can answer requests.
- **§14:** add the owner and captain messages.
- **2.6 and 15.2:** commissions are built, BROUGHT only; KOS revenue is renamed **KOS
  keeps**, and what KOS keeps today is renamed **KOS net**.
- **§16:** add the answer window, Ask vs Pre-approved, the fleet share and the cleaning
  fee.

---

## 13. Build waves

Sizes are rough, for one developer working with Claude. Waves 1 and 2 don't wait on
Luke's owner list. Wave 4's owner confirmation is switched on only after wave 3's owner
move. The move itself waits for wave 3's Set owner sheet, so each owner gets their nets
and an Ask or Pre-approved choice in one save, instead of ~221 boats defaulting either
way.

| Wave | Delivers | Deletes | Size |
|---|---|---|---|
| **0. Quick fixes and proof** (built 2026-10-26, 13.1) | <ul><li>`reserveIfPaid` calls `confirmIfReady` (the dead end)</li><li>`autoPayoutDate` and the payout cutoff use the local day after the trip (8.6)</li><li>Staff "Owner" becomes **Assigned** on the board, inquiries, the Log sheet and the filters</li><li>Pills always labelled</li><li>New boat requires an owner</li><li>The data fixes in 12.5 (except the owner list)</li><li>Every cron step and the Stripe webhook run against the `dev` database; trip 1005 as the live test (10.6)</li></ul> | <ul><li>The greeting emoji, Total users and Total boats</li><li>The KOS Yachts default in `admin-create-edit-boat-form`</li><li>The `'booking'` leftovers: kbar `SearchResult.type`, `/api/admin/calendar-events` `extendedProps.type` and `bookingId`, BoatShowcase `proposed`</li><li>The stale `DeskCalendar` comment</li></ul> | 2–3 days |
| **1. Shell, Today, People** (built 2026-10-26, 13.3) | <ul><li>Six labelled pills, the gear's Settings tabs, the + menu, search with one hit per person and Ask KOS, the bell</li><li>Today: the hero kept, Needs you, Next 7 days, Recent money</li><li>People list, person page, owner face at `/admin/people/owners/[id]`</li><li>Brokers without a login; the broker % row</li><li>All the redirects in 3.4</li></ul> | <ul><li>`/admin/customers/**`, `/admin/users/**`, `/admin/owners/**` pages (redirects stay); the Boats "Owners" button</li><li>The Inquiries, Customers, Users, Add-ons, Blog Posts, Marketing and Assistant pills</li><li>Marketing > Contacts</li><li>`CustomerDetailsCard` / `UserDetailsCard` and `CustomerTrips` / `UserRecords` duplicates</li><li>`DeskCalendar`, the hero's region pills, `NeedsAttention`</li><li>The Owners page paragraph about the Stripe balance</li><li>Filler eyebrows ("Customer", "Boats", "House account", "Inquiry")</li></ul> | About 1 week |
| **2. Trips, the trip page, the money card, Calendar** (built 2026-10-26, 13.4) | <ul><li>Trips over leads and trips, with lanes and the Next column</li><li>The lead face; one New door; in-app Reply (email, text)</li><li>The trip header with the gold button; the owner line with phone and link</li><li>**The money card**, with the label rename done everywhere at once (screens, `reports.data.ts`, `report-figures.ts`, `dashboard.reads.ts`, the assistant's tools, the CSV export, the docs) and the code rename in 2.2</li><li>Commission computed (BROUGHT only) on the card</li><li>Send the balance link; one Cancel and refund dialog</li><li>The Calendar pill and Find a free boat, shared with the composer's Free boats; the 8% warning</li><li>A captain picker that shows who's free; captain notices</li></ul> | <ul><li>`InquiriesScreen`, `InquiryScreen`, `LogInquirySheet`, "Log a reply"</li><li>`EconomicsPanel`, `BreakdownPanel`, `PaymentsPanel` and `SendToGuest` as separate cards</li><li>The text-only `StatusLine` "Next:"</li><li>The Trips board calendar view</li><li>"Who brought it" in ⋯</li><li>Per-payment refunds on cancel; the "Lowers the price by" field (it becomes a closed "Why" choice)</li><li>The "Charter value" label</li></ul> | About 2 weeks |
| **3. Boats on one page, and the owner move** (built 2026-10-27 except the data move, 13.5) | <ul><li>First: how its migration reaches prod (13.2)</li><li>Migration 0091 (12.1)</li><li>One boat page: click-to-block calendar, rates and money with Fill nets, booking rules with Owner approval, other calendars, listing, trips, insurance</li><li>The New boat sheet; the **Set owner sheet** (Ask or Pre-approved required)</li><li>Ops filters on the Boats list</li><li>**Then the data move:** Luke's list applied with the sheet (the rename to KOS fleet was done in wave 0); invites to the owners who want the portal</li></ul> | <ul><li>`BoatShowcase` (heat map, "Next on the calendar")</li><li>`/admin/boats/[id]/edit` and its three forms (`BookingSettingsForm`, `RatesEditor`, the Card-based `admin-create-edit-boat-form` with its `CardDescription` subtitles)</li><li>The long `/admin/boats/create` form; `/admin/boats/[id]/calendar` (redirect)</li><li>The public-search filters on the Boats list</li><li>House-as-placeholder: afterwards the fleet holds 2 boats, not 223</li></ul> | About 1 week, plus Luke's list |
| **4. Owner confirmation and the owner portal** (built 2026-10-27 except the 4-hour escalation and the statement download, 13.6) | <ul><li>Ask, remind, deadline, quiet hours and short notice in `tick`; the hold on Requested trips; late yes; decline with blocks</li><li>`/o/[token]`; the owner, guest and captain templates</li><li>AUTO for fleet (turned on now) and pre-approved boats; asking again on changes; owner notices</li><li>Overview with Waiting on you; Charters with Requests and the charter page</li><li>The owner boat page tabs: calendar with holds and imports and Connect a calendar; Rates and rules with "Ask me"; Listing in glass for every boat, insurance upload</li><li>Earnings with one set of payout words; Team in the account menu; the glass invite page; the payout nudge</li><li>`OWNER_STAGES` widened to asks</li></ul> | <ul><li>`OwnerOkDialog` as the only path (it becomes Answer for the owner, note optional)</li><li>"Request a change" → /contact</li><li>The Team tab</li><li>Money stats on Overview and per-boat money in `FleetRows`</li><li>`PAY_NOTES`, `PAY_STATE_HELP` and `statusChip` drift, and help in `title` tooltips</li><li>The cream theme for editing live boats</li><li>The Team page's "Invite a captain" subtitle</li></ul> | About 1.5 weeks |
| **5. Money, commission payouts, broker portal** (built 2026-10-27, with most of waves 0–4's leftovers, 13.7) | <ul><li>`/admin/money`: To collect, To pay (Zelle list, Stripe-balance-short), Commissions, Report with CSV</li><li>Commission locking and payouts (Zelle Mark paid, monthly payroll list)</li><li>Broker portal: Trips, Calendar, Earnings, bell, search, +</li><li>Automation health in the bell; Settings > Automations</li></ul> | <ul><li>The "Owed now" column and the due-now list in `OwnerPayoutsPanel` (they move to Money)</li><li>"Commissions only when above 0"</li><li>`/brokers/inquiries` (redirect)</li></ul> | About 1 week |
| **Later** | Everything in 10.5 | — | — |

### 13.1 Wave 0, built (2026-10-26)
On `dev`, not live. The gate is green: typecheck, lint with no errors, 1,236 unit
tests in 86 files, and the 14 database tests on a throwaway copy.

**What was done**
- **A payment confirms the trip when nothing else is missing.** `reserveIfPaid` now
  calls `confirmIfReady`. If staff recorded every boat's owner OK and captain before the
  money landed, the payment makes the trip Confirmed, and the guest gets
  `guest.trip_confirmed`. Their receipt then says "Your trip is confirmed." The staff
  message and the team's "Payment received" alert say Confirmed too.
  - Not when a captain is on another trip at the same time (rule 12.2). The trip stays
    Reserved, the team gets the captain clash alert, and assigning another captain
    confirms it.
  - Reopening a Lost trip clears the owners' OKs (rule 6.4: reconfirm). Money that
    landed while it was Lost reserves it, but an old OK can't confirm it. Captains stay.
- **Payout dates** follow 8.6: the local day after the trip, by date. Every screen that
  shows a payout date for a trip prints that date.
- **Assigned.** The staff member on a deal is "Assigned" on the board, the inquiries,
  the Log sheet, the filters, the reply-due alert and the refusal message. The URL keys
  (`staff`, `scope`) didn't change.
- **Pills always labelled.** The hover reveal is gone. Ten labelled pills don't fit
  beside the logo at 1280, so until wave 1 cuts them to six, they sit on their own row
  under it, a little tighter. The broker portal keeps one row.
- **New boat requires an owner,** with no default. The owner picker ends in a New owner
  row, which opens the New owner sheet over the form and picks the new owner. Staff
  don't lose what they typed.
- **`0090_kos-fleet`**, data only. The house account is renamed KOS fleet. Greece is
  turned off, but only while no boat is in it. Admin copy about the house record says
  KOS fleet; "KOS Yachts" stays wherever it's the brand.
- **Deleted:** the greeting emoji, Total users and Total boats (and their queries), the
  KOS Yachts default, the `'booking'` leftovers (kbar's copy of the search result type,
  the calendar feed's `'booking'` type, `bookingId` and `bookingStatus`, BoatShowcase's
  `proposed`, now `held`), the stale `DeskCalendar` comment, and the unused 24-hour
  payout setting.
- **Alerts count what they sent.** `alertTeam` now returns what happened for each
  recipient. A repeat tick shows `duplicate` in `job_run`, not a fresh "alerted", and
  nobody to alert shows as `noTeamRecipient`.

**What moved**
- **Trip 1003's $4,500 payout waits for Luke's owner list.** The "paid outside the
  app" row is on KOS fleet, and no record names the real owner. The only clue is a
  contact in the boat's owner notes, also on the 70ft Viking Princess. Once the owner is
  known, void the row and record it again to them, or just void it (12.5).
- **The 7 live boats with no rate wait for Luke:** rate them or hide them. All are in
  Miami, on KOS fleet, and off Instant Book. BACKLOG lists them.
- **Greece is hidden only in the data.** The pickers still list it from code
  (`REGION_IDS`). Wave 1 builds them from active regions.
- **To wave 1:** the "Welcome back" greeting itself. Only its emoji went.
- **To wave 4:** the general "the day after the trip" sentences (8.6).

**The proof (10.6).** Just after midnight on Mon Oct 26, every cron job (tick, daily,
calendar-sync, marketing-sync, owner-payouts) answered 200 against `dev` and wrote
its `job_run` row, and a missing or wrong secret got 401. The Stripe webhook refused bad
signatures, recorded each test event once, ignored a live-mode event, and kept a failing
one for retry. Nothing was due yet, so trip 1005's alert and payout couldn't fire live.
On a throwaway copy with the clock moved forward, the not-confirmed alert went out once
its 48-hour window opened (9 AM Mon) and wasn't sent twice, the trip completed after it
ended, and the $3,913 payout was released by the Thu Oct 29 run, not on the Wednesday
night. The one bug found, a job counting an alert it hadn't sent, is fixed.

**Left of the proof:** the live test on `dev` itself. Nothing calls the crons
locally, so someone has to:
- call `/api/cron/tick` twice between 9 AM Mon Oct 26 and 9 AM Wed Oct 28 (Eastern). The
  first shows `redirected`, the second `duplicate`, under not-confirmed-alerts.
- call `/api/cron/owner-payouts` on Thu Oct 29 at 11 AM Eastern or later. It should
  release trip 1005's $3,913 in Stripe test mode and email `owner.paid` to the test
  inbox.

### 13.2 Before wave 3: how a migration after 0088 reaches prod
> **Settled 2026-12-13: there is no release B.** The cutover is one night: prod goes
> through 0087, then on to 0107 in the same window (APP-STATE section 16, SCHEMA
> section 13). What follows is the question as it stood in October, kept for the record.

Wave 3 adds a migration (0091, 12.1). Today's runner can't ship it before release B, the
run that applies 0088 and drops the old tables (APP-STATE section 16).

- **Why.** The runner treats a file as pending only when its journal time is newer than
  the newest applied one. After release A, prod is at 0087.
  - `--through 0091_...` would apply 0088 to 0090 first. The runner refuses that without
    `--include-drop`, and with it, that's release B anyway.
  - Applying 0091 by hand makes it the newest row. Then 0088 to 0090 never look pending
    again, and release B quietly prints "nothing to apply".
- **When it bites.** Only if release A merges `dev` after wave 3 has landed: the
  code would read the new owner-answer columns while 0091 is held back.
- **Fix A, no code.** Finish release B before wave 3's code ships. If wave 3 is already
  on `dev` at the cutover, run release B straight after release A in the same
  session, making its pre-drop branch first.
- **Fix B, a runner change** (about 20 lines in `database/scripts/migrate.ts`, not
  built):
  1. A file is pending when its journal time isn't among the applied rows, not when it's
     newer than the newest.
  2. A new `--hold-drop` flag leaves the drop-legacy group (0088) out.
  3. Any other unapplied file older than the newest applied one is refused, so nothing
     runs out of order or is skipped quietly.

  Release A then runs `--hold-drop`: 0084 to 0087, 0089, 0090 and 0091 land, and the old
  tables stay for the report and `after-rebuild.ts`. Release B's plain run applies 0088
  alone. The rehearsal on a copy of prod uses the same order (`--hold-drop`, the report,
  then a plain run), which catches any later file that does depend on 0088. SCHEMA
  sections 6 and 13 and ARCHITECTURE 12.1 change with it.
- **0090 itself is harmless.** Release A's `--through 0087_rebuild-data` holds it back
  with 0088 and 0089, so the runner says 3 files held back, not 2. Release B applies
  0088, 0089 and 0090, each in its own transaction; if 0089's guard stops the run, 0090
  lands on the rerun. No code depends on it. For the week between, prod's house record
  still says "KOS Yachts" while the screens say KOS fleet. If that matters, run 0090's
  two updates by hand at release A, as reviewed statements. Both are safe to run again,
  so release B's 0090 then changes nothing.

Decide between A and B before wave 3 starts.

### 13.3 Wave 1, built (2026-10-26)
On `dev`, not live. The gate is green: typecheck, lint with no errors (the same 3
warnings), 1,401 unit tests in 101 files, and all 16 database tests. One thing hasn't happened yet,
and BACKLOG section 1 lists it:
- Nobody has opened the new screens in a browser. There was no admin session.

**What was done**
- **The top bar (3.1).** Six labelled pills: Today, Trips, Calendar, Boats, People and
  Money. Then search, +, the bell, the gear and the account.
  - From `lg` it's one row. From `md` to `lg`, the pills take a second row.
  - Below `md`, Today stays. The other five pills and Settings open from a round menu
    button. Search, + and the bell stay. Below `sm` the logo and the date go too.
  - The broker portal keeps its two pills inline on phones. "Inquiries" is now "Leads".
- **Search (3.3).** A new command bar (cmdk) replaces kbar. kbar's own filter dropped
  amount hits and reordered the ranking. The new bar finds:
  - trips by number, guest or amount: what's owed, the deposit while nothing is paid,
    the total, or a payment of exactly that much
  - leads, people, owners and boats, 5 of each. A person is one hit, and it opens their
    canonical page.
  - the pages and the + actions
  - last, "Ask KOS: …". It opens `/admin/assistant?q=` with the question typed in but not
    sent, so no assistant credits are spent by accident.
- **The + menu:** New trip · Log a lead · New boat · New owner (the New owner sheet, in
  place) · New person. "New blog post" is now the New post button on Settings > Blog.
- **Settings (3.3)** at `/admin/settings`. Tabs: Business rules · Add-ons · Campaigns ·
  Blog · Regions · Automations. Add-ons, Campaigns and Blog are the old pages, moved.
  Campaigns also has Import CSV (now Add contacts on the Mailing list, 3.3).
  - **Regions:** an On/Off switch per region. It saves at once and is logged as a
    settings change.
  - Business rules, Regions and the mailing address are a super admin's to change
    (`settings:edit`); an admin reads them, with "Read-only" in each panel's aside.
  - **Automations:** each job's last run, in Eastern time: OK or failed, and what each
    step did. Read-only.
  - **The region pickers** offer the active regions, plus the one a record already has.
    That covers the board, Calendar, Log a lead, a boat's booking settings and List your
    boat. Wave 0's Greece leftover (13.1) is done.
- **Today (9.1).**
  - The hero over the fleet photo: "Booked in {month}" with its line, and four chips:
    KOS revenue, To collect, Waiting on owners and Zelle to send.
  - No greeting (wave 0's leftover), no New trip button, no region pills.
  - Then Needs you and Next 7 days, with Recent money on the right from `xl`.
  - Each block loads on its own. If one fails, it shows a Retry and the others still
    render.
- **Needs you** is one read (`getNeedsYou`). Today's block, the hero's two counts and the
  bell all use it.
  - **Rows from today's signals** (interim decision 8), each with its button:

    | Row | Button |
    |---|---|
    | A lead or a request to book waiting for a reply | Reply |
    | A boat without its owner's OK | Answer for {owner}, and a glass Call when there's a phone |
    | No captain on a booked trip within 7 days | Assign a captain |
    | A balance overdue | Opens the trip |
    | A quote whose hold ends soon | Nudge {guest}: the quote again, by email or text |
    | Zelle owner pay due | Mark sent |
    | A failed message, Stripe event or job run (System, for 7 days) | Opens what it's about, the event in Stripe, or Settings > Automations |

  - **Nothing the old list showed is lost.** Every other Needs attention flag is a row
    that opens its record: paid not reserved, refund due or to review, dispute, payment
    on a closed trip, owner pay missing or to decide, calendar clash, failed payout and
    insurance.
  - **The groups:**
    - Now: overdue balances, disputes, refunds due, failed payouts, System rows, and
      anything past due.
    - Today: due within 24 hours.
    - This week: the rest.

    Five rows a group, then "+n more". Mine or Everyone is remembered for each viewer.
  - **The kinds are a registry** (`NEEDS_YOU_TYPES`). Wave 4's "didn't answer" and wave
    5's "Stripe balance short" each need one entry, their facts and a row builder.
  - **The bell** shows Now and Today. Its badge is red when Now has rows.
  - **Brokers** see only their own rows of the `BROKER_TYPES` kinds (since 2026-11-03):
    lead and request replies, a quote about to lapse, a late balance. They never see
    owner pay, System rows or an owner's phone.
- **People (9.6)** at `/admin/people` (the Directory, at `/admin/directory`, since
  2026-12-21; its Staff pill and Mailing list view moved to Settings then).
  - **The rows:** one per person (a customer with its login, a login with no customer,
    a broker with no login), and one per owner record. KOS fleet comes first, with "Kept
    by KOS". Sorted by last activity.
  - **Pills:** Everyone · Guests · Owners · Crew · Brokers · Staff, with the 9.6 columns.
    Then **Mailing list**, the old Marketing > Contacts.
  - **Filters:** Email list OK, Texts OK, Has a login, Deactivated.
  - **Add person** (+, or `?new=1`) asks what they are:
    - Guest
    - Owner: the owner sheet
    - Captain or Crew: a login, then their profile
    - Broker: a record with no login (since 2026-11-06: a login with its rate, 9.6)
    - Staff
  - **The person page,** `/admin/people/[id]` (now `/admin/directory/[id]`), takes a customer, user or broker id and
    redirects to the canonical one (3.4).
    - Blocks: Details (row editing, as on the old Users page), Trips and leads, Work,
      Commission (rate % and team or outside; since 2026-11-06 the Broker panel, 9.7),
      Owner of, Consent and Timeline.
    - A guest's gold button is New trip for {name}.
  - **The owner face,** `/admin/people/owners/[id]` (now `/admin/directory/owners/[id]`).
    - The header says how they're paid and who uses the portal.
    - Blocks: Waiting on them (Answer for {owner}), Boats (Move boats here, Move to…),
      Money, Team, Details and Timeline.
    - Money is what's due, waiting on a decision, coming and paid, with record and void.
    - Details is row editing, with Check with Stripe.
- **Money (9.9)** at `/admin/money`, with two tabs this wave:
  - **To collect:** guests' balances, grouped Overdue · Due this week · Later. Each row
    has Copy pay link, and the row opens the trip.
  - **To pay** (admins), in four groups:
    - Send by Zelle, with Mark sent
    - Going automatically: direct deposit for trips ending in the next 14 days, with the
      release day
    - Waiting on a decision: Set owner pay opens the trip
    - Problems: failed payouts, with Open owner
- **Leads under Trips:** the existing leads list at `/admin/trips/leads`, and the lead
  page at `/admin/trips/leads/[id]`. A Trips · Leads switch sits on the board, the list
  and the lead page.
- **Calendar** at `/admin/calendar`: the board's old calendar view, with its region
  filter.
- **Redirects** for every old page in the Deletes column, keeping the search and filters.
  APP-STATE section 11 has the table. Links, alerts and page refreshes use the new URLs.
- **Words (2.2):** Lead, Guest, Person, Assigned and KOS fleet on every screen touched,
  in the assistant's prompt and in the team's alerts. The money labels wait for wave 2.
- **Deleted:**
  - the Customers, Users and Owners pages (the redirects stay), with their tables and
    cards, including `CustomerDetailsCard`, `UserDetailsCard`, `CustomerRecords` and
    `UserRecords`
  - the Inquiries, Customers, Users, Add-ons, Blog Posts, Marketing and Assistant pills
  - Marketing > Contacts and its tabs
  - `DeskCalendar`, `NeedsAttention` and the activity feed
  - the hero's region pills
  - the Owners page's paragraph about the Stripe balance
  - the Boats "Owners" button
  - the four filler eyebrows
  - kbar, components and package.

**The interim decisions** (the lead's, for this wave)

| The spec | Wave 1 | Until |
|---|---|---|
| Leads are the first lane of Trips; `/admin/inquiries` → `/admin/trips?lane=new` | Leads under the Trips pill at `/admin/trips/leads`, with a Trips · Leads switch. `/admin/inquiries/**` redirects there. | Wave 2 |
| One New door for trips and leads | + has New trip, and Log a lead (`/admin/trips/leads?log=true`) | Wave 2 |
| Calendar is a boats × days grid with Find a free boat | `/admin/calendar` is the month calendar. `?view=calendar` redirects there. | Wave 2 |
| Waiting on owners opens Trips, Waiting on: Owner | It opens Today's Needs you | Wave 2 |
| Money: To collect · To pay · Commissions · Report | To collect and To pay only, with no placeholders | Wave 5 |
| Needs you with every kind in 9.1 | Today's signals only, with the kinds in a registry | Waves 4 and 5 |
| New boat is a sheet, `/admin/boats?new=1` | + opens `/admin/boats/create` | Wave 3 |

**Where it differs from the spec**
- **KOS fleet boats** get "Answer for KOS fleet" only on booked trips inside the 48-hour
  not-confirmed window. They don't count in Waiting on owners. Otherwise 223 boats would
  fill Needs you.
  - One rule, `ownerOkDue`, decides it for Needs you, the hero, Next 7 days ("KOS fleet,
    no OK") and the owner face.
- **An overdue balance's button opens the trip** ("Open KOS-1038"). To collect has Copy
  pay link instead of Send link and Record payment. There's no "send the balance link"
  action until wave 2.
- **The KOS revenue chip doesn't link** until Money > Report (wave 5). "Booked in" stays
  short ($41.3K).
- **No Undo** after a row's action. None exists yet.
- **Brokers' Needs you** has only the rows assigned to them, and since 2026-11-03 only
  the kinds they can act on (`BROKER_TYPES`). The old list also gave them the unassigned
  ones.
- **Regions:** a region with live boats can't be turned off. The switch says why.
- **The lead page** has the switch above its header and keeps its back arrow.
  - The admin leads list is titled Trips.
  - The switch reads "Leads · 3 open", the "Label · n" style of the owner's Charters tab.
- **People** (the Directory since 2026-12-21)
  - Import is on the Mailing list view (Import CSV and Sync), not a ⋯ on every view. The
    Mailing list is its own page since 2026-12-21, Marketing > Mailing list since
    2026-12-22. Since 2026-12-23 Import CSV is Add contacts, and Sync is gone (3.3).
  - The Mailing list's own list filter is now `?source=`, since `?list=email` picked the
    view (an old `?list=email` link now goes to Marketing > Mailing list).
  - On a phone it's the same table, with the secondary columns hidden.
- **The owner face**
  - No Open as owner: there's no read-only view as the owner yet.
  - No Ask again (wave 4), and no Agreed to texts (0091's `owner_account.sms_consent_at`).
  - No hero photo.
  - Boats is the list with Move, not cards with nets.
  - KOS fleet's Money isn't "Kept by KOS" yet. It needs wave 2's KOS keeps figure.
- **Money**
  - To pay also has Waiting on a decision. 9.9 has it, but interim decision 4 didn't
    list it.
  - The tabs sit right of the title.
  - Mark sent is a new Zelle dialog. The owner face's own Record a payout dialog stays,
    so two dialogs do the same job (BACKLOG).
- **Search by amount** runs only for a query written as money ($, a comma or cents), or
  3 or more digits that aren't an existing trip's number. It reads the 400 most recently
  changed trips from the last 365 days, then payments of exactly that amount. A balance
  of that amount that a bank payment still clearing covers reads "Balance clearing
  $1,040.00", not "Balance $1,040.00" (2026-12-29), and a bank payment of that amount
  that hasn't landed reads "Payment clearing $2,599.75", not "Paid" (2026-12-30).
- **Settings:** every tab is titled "Settings", in the compact layout, with the tab's
  action on the right. Business rules' subtitle became a note at the bottom.

**What moved**
- **To wave 2:**
  - leads into the board's lanes, with one New door and the composer's `?leadId=`
  - the Calendar grid and Find a free boat
  - Send the balance link. It then becomes the overdue row's button and To collect's.
  - the board's Waiting-on filter. The hero chip then opens it.
  - the KOS revenue → KOS keeps rename
  - "Kept by KOS" on KOS fleet's face
- **To wave 3:**
  - New boat as a sheet
  - the Owners pill's Asks column, and the owner face's Agreed to texts (0091)
  - the owner face's boat cards
- **To wave 4:**
  - Ask again, and the "didn't answer" row
  - the trip page's `OwnerOkDialog`. Needs you and the owner face already share
    `AnswerForOwnerDialog`.
- **To wave 5:**
  - Money's Commissions and Report. The KOS revenue chip then links to Report.
  - Stripe balance short, as a System row and a To pay problem
  - Use $480 in place
  - Zelle refunds to guests on To pay
  - Last reminder, Bank payments clearing, and Paid but the dates were taken, on To
    collect
  - the broker portal's bell, search and +
- **Done early:** most of wave 5's "automation health in the bell; Settings >
  Automations". Failed job runs, messages and Stripe events are System rows, and
  Automations lists each job's last run. Left for wave 5: a job that didn't run at all
  (`job_missed`).
- **In no wave yet:** Open as owner (BACKLOG).

### 13.4 Wave 2, built (2026-10-26)
On `dev`, not live. The gate is green: typecheck, lint with no errors (the same 3
warnings), 1,638 unit tests in 123 files, and all 36 database tests in 15 files on a
throwaway copy. No migration was needed: `inquiries.first_replied_at` was already there.
One thing hasn't happened yet, and BACKLOG section 1 lists it:
- Nobody has opened the new screens in a browser. There was no admin session.

**What was done**
- **The money words, first (2.2).** Screens, reports, the Today hero, the assistant's
  prompt and tools, and the code now use two words:
  - **KOS keeps:** what the guest pays, less owner pay, captain, add-on and trip costs,
    and tax (`kosKeepsCents`).
  - **KOS net:** KOS keeps less broker commission and Stripe fees (`kosNetCents`).
  - "Charter value" and "KOS revenue" are gone from the code. The hero's first chip reads
    "KOS keeps, {month}". The assistant's `revenue_summary` tool is now `monthly_summary`.
- **Trips (9.2)** at `/admin/trips`: one list over leads and trips.
  - **Lanes:** Open (the default), New, Quoted, Booked, Done and Closed.
    - Open is New, Quoted and Booked together, by next deadline. Done is newest first,
      and Closed goes by when it closed.
    - A search runs across every lane, open rows first. An empty lane says so in one
      sentence.
  - **What's in each lane:**
    - New: new and replied leads, and Requested trips
    - Booked: Reserved and Confirmed trips
    - Closed: closed leads, and Lost and Cancelled trips
    - A converted lead isn't in the list; its trip is.
  - **Columns:** Trip, Guest, Boat and when, Next, Total, Paid, KOS keeps and Assigned.
    KOS keeps is for admins only, and each viewer can hide it.
  - **Next** is one rule, `nextFor` in `features/pipeline/domain/next-move.ts`. The list
    and the trip page's gold button both use it.
    - When we have the ball, a gold verb: "Reply", "Send the quote", "Answer for Harbor
      Line", "Assign a captain", "Send Ben the balance link", "Nudge Ben", "Refund $480".
    - When someone else has it, a countdown chip: "Owner · 18h left", "Guest · hold ends
      9 PM", "Guest · balance due Sat Oct 31".
    - "Ready" when a booked trip is paid in full and every boat has its OK and a captain.
    - Trouble comes first, whatever the stage: a refund due, paid but not reserved, a
      dispute, a payment on a closed trip, an overdue balance, a calendar clash.
  - **Filters:**
    - Waiting on: Us, Owner or Guest
    - Mine, Unassigned or Everyone (admins)
    - In the Filters popover: region, source, boat, owner (admins only), staff
      member, and upcoming or past
  - **Old links:** `/admin/trips/leads` goes to `/admin/trips?lane=new` with its other
    parameters. `?log=true` goes to `/admin/trips/new`, `?view=calendar` to Calendar, and
    an old `?stage=` to its lane. `/admin/inquiries` now takes one hop, not two.
- **The lead face (9.3)** at `/admin/trips/leads/[id]` (brokers:
  `/brokers/trips/leads/[id]`). It's the trip page's layout, for a question.
  - **The header:** one gold button, Reply until someone has answered, then Build the
    trip. ⋯ has Close and Reopen. Under it, one line: email · phone · Assigned to.
  - **Left:** what they asked, Free boats for their date and group, and the timeline with
    the reply box on top.
  - **Right:** the money card, which for a lead is only the budget. With no budget, the
    left side takes the width.
  - A converted lead opens its trip. `/admin/inquiries/[id]` still resolves to the lead
    or the trip.
- **One New door (9.4)** at `/admin/trips/new` (brokers: `/brokers/trips/new`). The +
  menu's one item for it is "New trip or lead".
  - **Left:** the guest; when and who; Free boats for that slot (more than one boat makes
    a charter party); add-ons and discount; and what the trip is about.
  - **Right:** the live price and, for admins, where the money goes, with the amber line.
  - **One gold button:** "Save lead" while no boat is picked, "Send the quote" once one
    is. Save draft (glass) saves a Requested trip without sending it.
  - **Send to {guest} by:** Email and Text. Text is off unless the guest is on file and
    agreed to texts (rule 14.1), with "They haven't agreed to texts." or "No phone on
    file." under it. A guest typed in new can't be texted, so their quote needs an email.
  - It takes `?leadId=`, `?boatId=&start=`, `?date=`, `?length=` and `?guests=`. A bad
    parameter starts a blank trip instead of failing.
- **Reply (6.1 b, 10.1 row 4)**, on the lead face and the trip page: Email, Text (only
  with SMS consent), Log a call, or Note.
  - An email or text goes after commit through the messaging module, as `guest.reply`.
    So it's on the timeline, and off production it goes to the test inbox.
  - On a lead, the first answer claims it when it's unassigned, makes New into Replied,
    sets `first_replied_at` and stops the reply-due alert.
  - Outbound only. The guest's answer still arrives in the team's inbox.
- **The trip page (9.3)**
  - **The header:** the trip number above the guest's name, only "Created X ago" under
    it, one gold Next button, and ⋯. There's no status-chip line.
  - **From 1280px:** Trip details and the timeline take 8 of 12 columns on the left. Edit
    trip shows the price editor there too. The money card stays in place on the right as
    you scroll.
  - **Below 1280px:** one column, the money card first. On a phone the card starts folded
    to its last line.
  - **The owner line** under each boat:
    - the owner, linked to their face, and their phone for admins (call or copy)
    - their OK: "Said yes · Oct 18, 4:10 PM", or the time left and Answer for {owner}
    - a KOS fleet boat reads "No OK needed" until it's booked and close
  - **The reply box** sits at the top of the timeline. On a phone it's docked.
  - **Who brought it** moved from ⋯ to the money card's commission line (gone since
    2026-11-05: a trip's broker is who it's assigned to).
- **The money card (8.1–8.5).** The rule is `moneyCard()` in
  `shared/money/money-card.ts`. It's pure, and tested to the cent against 8.1.
  - **Guest pays:**
    - the lines, the service fee and the total
    - each payment: Deposit, Balance or Payment, with ⋯ Refund, Correct and, for a card,
      Stripe
    - refunds and lost chargebacks, each on its own dated line
    - the last line: Balance due, Left to pay, Refund due, or Kept (Cancelled and Lost)
  - **Where it goes** (admins only):
    - Guest pays, then Owner gets per boat, with when it moves ("releases Sun Nov 8",
      "due", "paid")
    - Captain and costs, and tax
    - KOS keeps, the commission, Stripe fees and KOS net
    - Owner gets, the costs and the commission each open their dialog.
  - **A broker** sees Guest pays and their commission ("Your commission").
  - **Commission (BROUGHT only)** is KOS keeps times the broker's own rate.
    - It reads "estimate" until wave 5 locks it, and nothing is stored.
    - With no broker it had a $0 line and Add a broker. Since 2026-11-05 a trip that
      isn't a broker's has no commission line, and its broker is who it's assigned to.
    - A broker with no rate reads "No rate set".
  - **KOS fleet (8.4):** "Owner gets · KOS fleet", $0.00, "Kept by KOS".
  - **The 8% line (8.5):** "KOS keeps is under 8%", in amber, on the card and in the
    composer. It shows when KOS keeps is under 8% of the guest's whole total (`lowMargin`,
    `LOW_MARGIN_BPS` = 800).
  - **Send to the guest,** at the bottom: the quote, the quote again, or the balance
    link, by email and, with consent, text. Copy link copies the trip page.
    - Without consent (or after a STOP) Text is off. The send checks again
      (`guestChannelProblems`): a text that can't reach the guest is refused with the
      reason, before the trip moves or the timeline says "sent". The same goes for the
      composer and the balance link.
- **Send the balance link (10.1 row 27).** The guest's trip link to pay what's left, sent
  now, by email and, with their consent, by text. It's the gold verb inside the reminder
  window or once overdue: on Trips, on the trip page and on Needs you's overdue row.
- **Cancel and refund:** one dialog.
  - A closed Why: guest, weather, boat, KOS or other.
  - One refund amount. `planRefund` (`shared/money/refund-split.ts`) splits it across the
    payments: card first, then newest first.
  - For admins, each owner's pay, filled in from their share of what was kept. It's saved
    with the cancel, so no Decide step follows.
  - A Zelle, cash or check part is recorded when staff tick that they sent it. Otherwise
    the cancellation says it: "$X to send back by Zelle".
  - **Refunds take a closed Why too,** instead of "Lowers the price by". Money paid twice
    or taken by mistake lowers nothing. A cancellation, goodwill or price-change refund
    lowers the price by the refund, less anything overpaid before it.
- **Calendar (9.5)** at `/admin/calendar`: boats × days.
  - **The grid:** 14 days from today, or `?range=week` or `month`, from `?from=`. Filters:
    region, size and owner. On a phone it's a list by day.
  - **Each cell** shows the trip, hold, block or imported event.
    - A click on a free day starts a trip.
    - Dragging across a row opens Block dates for those days.
    - An imported event that clashes with a trip is flagged.
  - **Find a free boat:** date, start, length and guests (`?date=&at=&len=&guests=`).
    - Its cards are the one place free boats and their prices show: each free boat's
      all-in price for that length, KOS keeps, and whether the owner is asked.
    - The busy boats are listed with why.
    - With none free at that time, it says when some are: "3 boats are free at 2 PM".
  - **One rule** for the Calendar, the composer and the lead face: `findFreeBoats`
    (`features/availability/domain/free-boats.ts`).
  - Old `?view=calendar` and Bookings `?month=` links land on the grid.
- **Captains**
  - **The picker** (`CaptainPicker`) on the trip page and in Needs you. It's searchable,
    with the free captains first.
    - A busy captain is greyed out, with the trip: "On KOS-1047".
    - So is one whose license runs out before the trip.
    - Over their passenger limit is a warning.
    - The server checks again under the lock.
  - **Notices (10.1 row 25):**
    - `captain.trip_assigned`, with the trip sheet and an .ics invite, when a captain is
      put on a boat
    - `captain.trip_tomorrow`, from the daily job, the day before
    - Each goes by email, and by text when the captain has a phone (whether captains can
      opt out is Luke's question 12 in SCHEMA-REVIEW). Off production they go to the test
      inbox.
- **The broker portal:** `/brokers` is the same list, with their own leads and trips
  (the unassigned ones went on 2026-11-03), and one Trips pill. `/brokers/inquiries`
  goes to `/brokers?lane=new`. Links in team alerts become broker paths (`brokerLink`),
  and a broker gets only the alerts about a job they can do (`BROKER_ALERTS`).
- **Today:** Waiting on owners counts one per trip and opens `/admin/trips?waiting=owner`,
  which lists those trips.
- **Words:** team alerts say "lead" and "Guest", and "That lead doesn't exist".
- **Deleted:**
  - `InquiriesScreen`, `InquiryScreen`, `InquiriesInbox`, `InquiryActions`,
    `LogInquirySheet` and "Log a reply"
  - wave 1's leads list and the Trips · Leads switch
  - `EconomicsPanel`, `BreakdownPanel`, `PaymentsPanel` and `StatusLine`, with
    `next-step.ts`
  - the old Trips board and its calendar view: `TripsBoard`, `StaffMonthCalendar` and
    their parts
  - "Who brought it" in ⋯
  - per-payment refunds on cancel, and the "Lowers the price by" field
  - the "Charter value" label
  - code with no callers left: `board.actions.ts`, `PaymentStatusBadge`, `NeutralChip`,
    `getBoardCounts` and `getCaptainsForAssignment`

**The interim decisions** (the lead's, for this wave)

| The spec | Wave 2 | Until |
|---|---|---|
| A commission row (BROUGHT), recomputed, locked at Completed (10.1 row 34) | Worked out on the card only, at the broker's own rate, marked "estimate". A trip can't hold its own rate. | Wave 5 |
| Each boat says Ask or Pre-approved (`boat.owner_approval`) | Worked out: KOS fleet never asks, an Instant Book boat is Pre-approved, every other owner's boat asks | Wave 3 (0091) |
| Owners are asked, with a deadline | An owner's OK is due the not-confirmed window before the boat. Until then Next reads "Owner · 18h left"; after it, staff Answer for {owner}. | Wave 4 |
| "Ask {owner} and send" in the composer | Save lead, or Send the quote | Wave 4 |
| Tell the owner, in Cancel and refund | Not built: there's no message to owners about a cancel yet (10.1 row 17) | Wave 4 |
| Zelle refunds to guests on To pay | The cancel records a hand refund once staff tick that they sent it. Otherwise its note says what to send back. | Wave 5 |
| Reply threading | Outbound only | Later (10.5) |

**Where it differs from the spec**
- **A Next the viewer can't do is a chip.** Refunds and refund review read "Super admin ·
  {verb}". For a broker, the team's steps on their own trips read "KOS team · {verb}"
  (2026-11-03): a dispute, the owner's answer, a captain, and changing a booked trip (Offer
  another boat, Fix the calendar clash). Assigned's Claim is the admins' one Claim
  button; "Claim it first" went with the pool.
- **Waiting on: Owner** lists every trip with an owner's boat still waiting on its OK
  (`awaitsOwnerOk`), whatever its Next says. So the hero's number equals the rows.
  Owner and Guest skip Done and Closed. Us reads every lane: a refund due or owner pay to
  decide can wait on us after a trip.
- **Who sees owner names:**
  - Admins see them everywhere.
  - Brokers, team brokers included, read "the owner" everywhere (2026-11-03); KOS fleet
    always shows. A broker's owner filter in Free boats is ignored. The owner's phone
    stays admin-only.
- **Block notes and imported summaries** show only to staff who see every trip. Others
  read "Busy" (2026-11-05; before, the kind of block).
- **The money card**
  - The Owner gets line uses the mockup's shorter words ("4-hour net · direct deposit ·
    releases Sun Nov 8"), without 8.1's sentence about the share held in their Stripe.
  - An owner on a decision hold reads "Waiting on a decision".
  - $0 Stripe fees and $0 Captain and costs lines are left out. KOS net always shows.
  - On a Completed trip the commission still reads "estimate" (the broker: "estimate
    until it's locked"), since nothing is frozen until wave 5.
  - Cancelled: commission is estimated on what KOS kept, as "owed". A Lost trip pays
    none.
- **The trip page** goes to two columns at 1280px (`xl`), not `md`. The reply box is at
  the top of the timeline, not a panel of its own.
- **The lead face** shows the budget twice: in the header, where a trip's total goes, and
  in the money card.
- **The Calendar** adds `?range=week|month` and the size filter. Dragging across a row
  blocks dates, and imported clashes are flagged. The grid shows no prices; Find's cards
  do.
- **The composer** keeps Save draft beside its one gold button. Converting a lead that has
  no boat yet offers no save.
- **Captains**
  - "Busy" means another booked or held trip boat at an overlapping time. There are no
    captain blocks or time off in the data.
  - The picker's read makes several calls and takes today from the clock; it's read-only,
    and the assign re-checks everything.
  - Messages have a new `crew` audience, delivered like owner mail.
  - Assign, unassign and reassign sends the notice again. A new time sends the reminder
    again.
- **Code names beyond the words:** `revenueCents` → `kosKeepsCents`, `revenueByBoat` →
  `kosKeepsByBoat`, `revenueByMonth` → `monthlyFigures`, `getRevenueTrend` →
  `getMonthlyTrend`.
- **The list and the trip page** build Next's facts separately, from their own data. Both
  go through `nextFor`.

**What moved**
- **To wave 3:** `boat.owner_approval` replaces the worked-out Ask or Pre-approved.
- **To wave 4:** "Ask {owner} and send"; telling the owner about a cancel; a notice to a
  captain taken off a boat or whose trip is cancelled.
- **To wave 5:**
  - storing and locking commission, and whether a cancelled trip pays it
  - the guest's Zelle refunds on To pay, and a pending state for hand refunds not yet
    sent (until then the card's Kept counts them as kept)
  - the assistant's tools reading the new lanes (they still read the old board door,
    `getTripsBoard`)
- **Done early:** wave 5's `/brokers/inquiries` redirect.
- **Not done, and in no wave yet:**
  - Send link on Money > To collect. It still has Copy pay link.
  - "Kept by KOS" on KOS fleet's owner face Money (13.3).
  - 10.1 row 2 (a marketplace lead assigned to whoever last worked the guest) and row 5
    (a lead closed after 21 days with no activity).

### 13.5 Wave 3, built (2026-10-27)
On `dev`, not live. The gate is green: typecheck, lint with no errors (the same 3
warnings), 1,667 unit tests in 125 files, the build, and all 43 database tests in 16
files on a throwaway copy. 0091 is applied to the `dev` database, and the fixture
rehearsal runs through it. Two things haven't happened yet, and BACKLOG section 1 lists
them:
- Nobody has opened the new screens in a browser. There was no admin session.
- **The data move.** Luke's owner list isn't in, so no boat has moved and no invite has
  gone out.

**What was done**
- **Migration `0091_owner_answer` (12.1)** adds the nine columns and their checks.
  - Two backfills run between the new columns and their checks:
    - the OKs already recorded become `PHONE`
    - KOS fleet and Instant Book boats become `PRE_APPROVED`
  - Every other boat asks, the column's default.
  - On `dev` there were 3 recorded OKs, not 2, and all 3 are `PHONE` now. Of 224
    boats, 223 are Pre-approved and 1 asks.
- **Answer for the owner records how they answered.** By phone and By text pills save
  `owner_answered_via`, and the note is optional. The owner line reads "by phone" or "by
  text".
  - Reopening a trip, swapping a boat or changing the time clears the yes. The way they
    answered and any no are cleared with it (`NO_OWNER_ANSWER`).
- **Ask or Pre-approved is stored** in `boat.owner_approval`, replacing wave 2's
  worked-out rule in Free boats, Find a free boat and the composer. It saves through the
  booking settings:
  - A KOS fleet boat is always saved Pre-approved, and the server refuses Ask on one.
  - Ask with Instant Book on is refused with the reason, and the database checks it too.
- **The boat page (9.8)** at `/admin/boats/[id]`, in the mockup's order. Each row saves
  itself and shows its own error.
  - **The header** sits over the photo:
    - chips: Live, Hidden or Owner listing; Asks owner or Pre-approved; Instant Book
    - "Owner {name} (Change) · Paid by … · Listing run by KOS"
    - Booked this year and KOS keeps this year
    - the actions: the gold New trip on this boat, Public page, and ⋯ (Hide while it's
      live, and Delete)
  - **To go live** shows while the boat is hidden. The items are at least 5 photos, a rate
    with the owner's net (for KOS fleet, a rate guests can book), a region, where it
    leaves from (since 2026-12-25), and insurance that hasn't ended. Each item links to
    its block. Put it live is always there.
  - **Calendar:** the month grid, with `?month=2026-11`.
    - Trips show gold, holds dashed and blocks hatched.
    - Click or drag days to block them, and click a block to lift it.
    - Under it: the Connected calendars with their sync state and Retry, and the export
      feed link.
  - **Rates and money:**
    - Margin, with the new guest prices previewed before you save.
    - Each length shows its net, guest price, margin and whether it's bookable.
    - Chips: "Set by hand", and an amber "Can't be quoted" on an owner's rate with no
      net.
    - The cleaning fee.
    - Fill nets from guest prices, in one confirm. It uses `suggestedNetFromPrice` in
      `shared/money/rates.ts`.
  - **Booking rules:** region, guests, minimum hours, notice, turnaround, hours, Instant
    Book, and Owner approval.
  - **Listing:** photos (a dialog with drag to reorder), specs, features, description and
    add-ons.
  - **Trips:** the next 5, and All trips (`/admin/trips?boat=…`).
  - **Insurance:** the end date, amber within 45 days and red once it has ended, and the
    policy details.
  - **The layout:** from 1280px, the calendar (5 of 12 columns) sits beside rates (7 of
    12). Then three columns: rules, listing, and trips over insurance. Below 1280px it's
    one column.
  - **Anchors:** `#calendar`, `#rates`, `#rules`, `#listing` and `#insurance`.
  - **The year's figures** (`boatFigures` in `report-figures.ts`):
    - Booked: the boat's own lines on booked trips.
    - KOS keeps: its `kosKeepsByBoat` share.
- **The New boat sheet** on the Boats list (+ → New boat, or `?new=1`). It asks for:
  - name, and the owner (required)
  - Owner approval (required; hidden for KOS fleet, which never asks)
  - region, type, make and model, length and guests

  It lands on the boat page.
- **The Set owner sheet** opens from Change in the header. It takes an existing owner or
  a new one.
  - A new owner: name, person or business, email, phone, and how they're paid (direct
    deposit, or Zelle with their Zelle; optional since 2026-11-09). Send invite is
    offered for a new owner only, once an email is typed.
  - Why it moves: a sale or a correction.
  - Owner approval, required with no default.
  - A net for each rate, suggested from its guest price.

  One save (`setBoatOwner`) creates the owner when it's new and moves the boat with
  `changeBoatOwner` or `correctBoatOwner`. It also sets the approval and the nets. The
  door sends the invite after the commit.
- **The Boats list's ops filters:** search, Live or Hidden, region (and No region, since
  2026-12-25), owner (KOS fleet is one), Ask or Pre-approved, and No rate. The table has
  Owner and Owner approval columns and an amber No rate chip.
- **The Calendar pill** opens a block or an imported event on the boat page's calendar,
  at that month. A submitted owner listing's notice links to the boat page.

**The interim decisions** (the lead's, for this wave)

| The spec | Wave 3 | Until |
|---|---|---|
| First: how 0091 reaches prod (13.2) | Skipped. The redesign is a trial, so no prod or cutover work | A cutover, if one is planned |
| The owner contact (`owner_account.contact_email`, `contact_phone`) | Unchanged. Whether it should follow the main owner once they sign in is still open. | Aidan decides |
| The data move: Luke's list applied with the Set owner sheet, and invites | Not done: the list isn't in. Staff can apply it themselves with the sheet. No boat moved, no invite sent. | Luke's list |
| Old boat URLs | `/admin/boats/[id]/edit` → the boat page. `/admin/boats/[id]/calendar` → `?month=…#calendar`, keeping `month`. `/admin/boats/create` → `/admin/boats?new=1`, keeping `owner`. | Kept |

**Where it differs from the spec**
- **Blocks, not tabs.** The boat page is one page of blocks, as 9.8 and the mockup show.
  `?month=` picks the calendar's month, and the anchors jump to a block.
- **On a phone** the calendar is the mockup's compact month grid (tap a day to block
  it), not 9.8's week strip. The rates become one card per length, as specified.
- **Holds read their reason** ("Quote sent"), not "Owner asked", since owners aren't
  asked until wave 4. Owner-use blocks are hatched with their block words.
- **The Trips block** chips each row with its stage, and puts the payment state on the
  second line. It has no guest count: the list's rows don't carry one.
- **Insurance has no document.** There's no column for a file, and 0091 was the only
  migration allowed. The block edits the end date and the policy details.
- **The year's figures** count the calendar year on the boat's clock.
  - Booked this year is the boat's charter, cleaning, add-on and other lines on booked
    trips, before fees and tax (as BoatShowcase counted).
  - KOS keeps this year includes what KOS kept on cancelled trips.
- **KOS fleet boats** show the margin field too, so nothing that was editable is lost.
  Their Owner approval row is read-only ("Never asked").
- **Rows** use a compact row editor (label left, value right, a pencil, an inline
  "Saved"), as in the mockup. It works like the person page's rows.
- **Hide** is in ⋯ only while the boat is live. **Put it live** stays allowed while
  checklist items are open; the server still requires a region and, since 2026-12-25,
  where the boat leaves from.
- **The New boat sheet** also asks for type, length and guests, because those columns are
  NOT NULL. Type starts at Yacht. It doesn't ask for the first rate's net (9.13): rates
  are set on the boat page.
- **The Set owner sheet**
  - It offers Send invite only for a new owner with an email. An existing owner is
    invited from the Team block on their owner face.
  - Why it moves is required whenever the boat changes owner. It starts on "Filed under
    the wrong owner" for a boat with KOS fleet now, and has no default otherwise.
- **Setting nets keeps a guest price set by hand, or one that had no net before.** So no
  live guest price moves when nets go in. A price that followed a net moves with the new
  net (rule 3.2).
  - Fill nets works the same way. So every rate it fills shows "Set by hand", and later
    margin changes won't move those prices.
- **Events:** Owner approval saves through the booking settings, so it's logged as
  `boat.settings_changed`. Creating an owner from the sheet logs no event of its own, as
  New owner never did.
- **Done early:** the By phone and By text pills (planned with wave 4), so `via` records
  how the owner answered.
- **Gone from the Boats list:** the Featured view and the Category column, as
  public-site filters.
- **Gone from the boat:** BoatShowcase (its heat map, charts and KPIs), the FullCalendar
  month, week and list views, and the separate Blocked dates list.

**What moved**
- **To wave 4:** holds that read "Owner asked"; the insurance document (it needs a
  column).
- **Waits on Luke's list:** the data move. KOS fleet still holds 223 boats.
- **Not done, and in no wave yet:**
  - + → New owner still opens the old New owner sheet, with no boat and no Ask or
    Pre-approved choice. 9.8 says it should be the Set owner sheet, but the approval is
    per boat, so this needs a decision.
  - The owner face's Move boats doesn't touch `owner_approval`. A boat moved to KOS
    fleet that way can keep Ask. It's harmless until wave 4 asks owners.

### 13.6 Wave 4, built (2026-10-27)
On `dev`, not live. The gate is green: typecheck, lint with no errors (the same 3
warnings), 1,789 unit tests in 134 files, the build, and all 67 database tests in 19
files on a throwaway copy. Migration 0092 is applied to the `dev` database, and the
fixture rehearsal runs through it. Two things haven't happened, and BACKLOG section 1
lists them:
- Nobody has opened the new screens in a browser. There was no admin or owner session.
- **No real owner has been asked.** `ALLOW_REAL_SMS` was never set and no cron endpoint
  was called. The ask, reminder, deadline and message paths were proved by database
  tests on throwaway copies. Off production, owner email goes to Resend's test inbox.

**What was done: owner confirmation (section 7)**
- **Which boats ask (7.1).** A boat set to Ask, whose owner isn't KOS fleet. KOS fleet and
  Pre-approved boats get their OK as `AUTO` when the trip is Reserved. The pure rules are
  in `features/trips/domain/owner-ask.ts`.
- **When (7.2):**
  - a website Request to book on an Ask boat, at once
  - a staff trip, when staff press **Ask {owner} and send**. The owner's yes sends the
    quote by itself. With "I already have the owner's OK" ticked (By phone or By text, an
    optional note), the button reads **Send the quote**.
  - a booked trip whose time, length, boat or owner pay changes: the OK is cleared and
    the owner is asked again with a "Changed:" line. A Confirmed trip goes back to
    Reserved.
  - **Ask again**, which kills the old link
- **Who is asked (7.3)** is one function, `ownerRecipients`
  (`features/owner-accounts/queries/owner-recipients.reads.ts`, with the pure
  `pickOwnerRecipients`):
  - Email goes to the account's Owner and Manager members, leaving out deactivated ones,
    and to the account's contact email (since 2026-11-09), which sees the pay only when
    nobody is left.
  - A text goes to the contact phone, only when `sms_consent_at` is set and
    `sms_opted_out_at` isn't. It shows the pay only while nobody has joined
    (`textSeesPay`), like the contact email.
  - Managers get the ask without the pay.
- **The window (7.4):** `owner_answer_hours` more than 7 days out (Settings > Quotes and
  alerts, "Owner's answer window", default 24), 8 hours from 2 to 7 days, 2 hours under
  48 hours.
  - The reminder goes at the halfway point. The deadline is never later than 3 hours
    before the start.
  - Texts go only from 8 AM to 9 PM, boat-local. An ask in quiet hours emails at once,
    texts at 8 AM, and starts its window at 8 AM.
  - **Short notice** (8 AM would pass the cap): both go at once, the deadline is the
    cap, and staff are alerted with the owner's phone.
  - Under 3 hours to the start, nothing goes by link. Staff get "Call {owner} now".
  - The tiers, the cap, quiet hours and the 2-hour grace are `RULES` in
    `shared/domain/policy.ts`.
- **The hold (7.5).** The ask puts a `QUOTE_HOLD` on the Requested trip boat until the
  deadline plus 2 hours. A yes turns it into the normal quote hold. When it runs out, the
  sweeper logs "No answer from {owner}; date released".
- **The link, `/o/[token]` (7.3, 9.11).** An HMAC (`features/trips/domain/owner-link.ts`)
  over the trip boat, its boat, its owner and `owner_asked_at`, with no token table. It
  works until the start. A bad or old link gets "This link doesn't work." with KOS's
  phone, and no data. The page is the charter page in answer mode, with "Text me future
  requests".
- **A yes (7.6)** records `owner_confirmed_at`, `owner_answered_via` and who answered.
  A Requested trip moves to Quoted, the quote goes to the guest, and Pay unlocks. On a
  booked trip with a captain, it confirms the trip.
- **A no (7.7)** records the reason: Booked elsewhere, Using it myself, Maintenance, Not
  at this price, or Other.
  - "Block these dates" is ticked by default for the first three. It adds a `BLOCK`,
    `OWNER_USE` or `MAINTENANCE` row.
  - The hold is released and the assigned person is emailed. A website request's guest
    gets `guest.request_declined`.
- **No answer (7.8):** at the deadline the timeline logs "No answer from {owner}", once
  per ask. **A late yes** retakes the date if it's free. Otherwise the page says the date
  was taken, `trip.owner_date_taken` is logged and staff are alerted.
- **The guest meanwhile (7.9):** `guest.request_received` says when they'll hear. Their
  trip page shows the price with Pay locked, "Confirming your date with the boat.", and
  checkout refuses too.
- **After payment (7.11):** owners of booked trips get `owner.new_booking` (not KOS
  fleet). A Pre-approved owner's has a "Can't do it" link, and their charter page offers
  Can't do it alone.
- **Owners are told** with `owner.trip_changed`, `owner.trip_cancelled`,
  `owner.answer_recorded` and `owner.date_released`. Only the ask and its reminder are
  texted.
- **Captains and guests on a change:** `captain.trip_cancelled` when the trip is cancelled
  or the boat dropped, `captain.trip_assigned` again with the new invite on a new time,
  and `guest.trip_rescheduled` on a booked trip.
- **The tick** runs a new `owner-asks` step after the not-confirmed alerts: held texts at
  8 AM, reminders and deadlines.
- **Events:** `trip.owner_asked`, `trip.owner_declined`, `trip.owner_no_answer`,
  `trip.owner_date_taken` and `trip.owner_told`.

**What was done: staff (7.10)**
- **The owner line** on the trip page comes from one pure rule, `ownerJob`
  (`features/trips/domain/owner-job.ts`). It shows where the OK stands and offers:
  - **Ask again**
  - **Answer for {owner}:** yes or no, the reason and Block these dates for a no, By phone
    or By text, and an optional note. KOS fleet can only record a yes.
  - **Change pay and ask again** (admins, after "Not at this price")
  - **Offer another boat:** Free boats for the same slot and group. Picking one swaps the
    boat, reprices it and asks its owner.
- **Needs you and the bell** have rows for no answer, a no, a late yes on a taken date,
  and short notice or "Call now". Nothing shows while the clock runs. Today's hero counts
  Waiting on owners.
- **Cancel and refund** has a "Tell {owner}" tick, on by default.
- **The owner face** has Agreed to texts (a switch on the Details row) and Ask again on
  Waiting on them.
- **Outside brokers** (every broker since 2026-11-03) see "the owner" in place of owner
  names on the timeline, in Needs you, and in Ask and send's message.
- **Move boats** on the owner face now asks for Ask or Pre-approved, unless the boats move
  to KOS fleet, which saves Pre-approved.

**What was done: the owner portal (section 4, 9.10–9.12)**
- **Tabs:** Overview, My boats, Charters, and Earnings for the Owner role. Team, the owner
  switcher and Exit are in the account menu.
- **Overview:** the hero, Waiting on you (request cards with the two answers), Coming up,
  Needs attention, and the 4-week outlook. No money stats.
- **Charters:** Requests, Upcoming, Past and Cancelled. Each opens
  `/owner/charters/[tripBoatId]`, the same page as the link, with what happened. Another
  owner's charter is a 404. Requests never count in earnings or the statement.
- **The boat page** has three tabs:
  - **Calendar:** trips, holds, blocks and imports, with Connect a calendar. Owners can
    connect, pause and remove calendars on their own boats.
  - **Rates and rules** (Owner role), with "Ask me before each booking"
  - **Listing**, in glass for every boat, with the insurance policy's document
- **Earnings:** next payout, booked ahead, by month, by boat and the statement, in one set
  of payout words (`features/owner-dashboard/payout-words.ts`, 8.7).
- **The invite page** is in glass, at the same URL.
- **Migration `0092_boat_insurance_document`** adds `boat.insurance_document_url`.

**Gone**
- The staff `confirmTripBoat` door, action and schema. Answer for is the only path. (The
  `confirmTripBoat` use case, which called it, went in the 2026-11-04 tidy-up.)
- The Team tab; `FleetRows` and the money on Overview; `PayoutsList`, `BlocksPanel`,
  `BookedCalendar` and `OwnerSwitcher`; `PAY_NOTES`, `PAY_STATE_HELP`, `payStateHelp`,
  `PAY_STATE_TONES`, `payoutSummary`, `CHIP_TONE_CLASSES` and `countdown`.
- The cream List your boat flow for a live boat: it redirects to the Listing tab.

**The interim decisions** (the lead's, for this wave)

| The spec | Wave 4 | Until |
|---|---|---|
| Who an ask goes to (7.3) | One function, `ownerRecipients`. The contact model is unchanged. | Aidan decides whether the contact follows the main owner |
| KOS fleet AUTO only after the owner move (7.12) | On now. 223 of 224 boats on `dev` are KOS fleet, so they never ask. | Luke's list |
| Prove it (10.6) | Database tests on throwaway copies only. No real text, no cron call. | A smoke pass |
| Migrations | One, 0092, for the insurance document | — |
| Out of scope | Luke's list and moving boats; + → New owner; Fill nets' "Set by hand"; the money tabs, commissions and the broker portal (wave 5) | Aidan, Luke, wave 5 |

**Where it differs from the spec**
- **The link never shows pay.** Every email recipient gets the same link, so pay shows
  only in the Owner-role email and text and in the portal.
- **The HMAC covers the boat and the owner too,** so a swap or an owner move also kills
  old links. An old link gets the bad-link page, not "This charter changed".
- **A text held through quiet hours** goes at 8 AM without the "Changed:" line.
- **When an owner has no email or phone,** the short-notice alert goes out too.
- **A no on a booked trip** adds no block, because the trip keeps its dates.
- **A new owner pay** on a trip the owner knew about clears the OK and asks again.
- **Send the quote on a Requested trip** with an Ask boat and no yes asks the owner. It
  doesn't ask again while an ask is out; Ask again does.
- **`owner.trip_cancelled`** also goes when an asked trip is marked Lost. Nothing goes for
  a charter that has started, or one the owner said no to.
- **No new captain template for a new time:** `captain.trip_assigned` goes again.
- **"No answer"** is logged once per ask with a key in the event's data, so no column was
  needed.
- **The link's secret** is `OWNER_LINK_SECRET`, else `BETTER_AUTH_SECRET` or
  `AUTH_SECRET`, with a fixed secret off production.
- **The owner line** reads "Asked 40 min ago · answer by 6:00 PM", without "by text and
  email": the channels aren't stored on the trip boat.
- **Offer another boat** on Needs you and Trips opens the trip page with
  `?offer=<tripBoatId>`, not a dialog on Today.
- **The declined row** offers Offer another boat. Mark lost stays in the trip page's ⋯,
  and the row doesn't show the amount paid.
- **Short notice and "Call now"** are one Now row type, with Answer for as the gold
  button.
- **Older data:** an Ask boat quoted or booked with no ask out, and a fleet or
  Pre-approved boat booked without its `AUTO` OK, keep wave 2's not-confirmed rule.
- **Waiting on owners** counts asked, overdue and never-asked owner boats, one per trip.
  Declines don't count.
- **The owner's phone** stays admins-only, so brokers' rows have no Call.
- **Overview drops "Your boats"**, and My boats' cards lost their money.
- **Needs attention shows problems only:** insurance ending, no payout method, a returned
  payout, and a self-listed draft or changes requested. A rate with no net and a
  calendar that stopped syncing aren't built. Its buttons are glass, so a request card's
  yes stays the one gold button.
- **Payout words** add Sending (a pending payout) and Dispute. A refund before the trip
  reads "On hold", which 8.7 doesn't cover.
- **"Problem with this charter? Tell KOS"** is a call link to KOS's phone. Nothing is
  logged.
- **What happened** on the charter page is worked out from the answer and the stage. The
  booked date and "Time changed" lines aren't shown.
- **The owner's Listing tab** edits photos, type, size, features, safety, description and
  insurance. Name, make and model, Leaves from, Includes, add-ons and staff notes stay
  staff-only.
- **The boat page** drops its stats and its charter lists: charters are on Charters, and
  trips show on Calendar.
- **The account menu** opens from an avatar, as in admin, so there's no Exit pill. It has
  no Notifications or Contact details.
- **The owner calendar** has no export feed, and Coming up has no captain chip.
- **The insurance document** is a public ImageKit URL under `/boats/<id>/insurance`, like
  photos. It isn't a private file.

**What moved**
- **Not built, in no wave yet:**
  - A no's escalation to all admins after 4 working hours (7.7.6)
  - The timeline's Auto and Owner chips (9.3)
  - The owner's Notifications setting (text consent) and Contact details
  - Earnings' "Download a monthly statement"
  - "Tell KOS" as a logged report with an alert, and the "Time changed" lines
  - Holds that read "Owner asked": the calendars still read "Quote sent"
- **Waits on Aidan:** the contact. Until then, whoever ticks "Text me future requests" on
  a shared link turns texts on for the account's contact phone.

### 13.7 Wave 5, built (2026-10-27)
On `dev`, not live. Wave 5 also closed most of what waves 0 to 4 left. What's still
open, and every decision Aidan owes, is in BACKLOG. The gate is green: typecheck, lint
with no errors (the same 3 warnings), 1,917 unit tests in 150 files, the build, and all
124 database tests in 28 files on a throwaway copy. Migration 0093 is applied to the
`dev` database, and the fixture rehearsal runs through it. As before:
- Nobody has opened the new screens in a browser. There was no admin, broker or owner
  session.
- **Nobody real was messaged.** `ALLOW_REAL_SMS` was never set and no cron endpoint was
  called. The new jobs, messages and money paths were proved by database tests on
  throwaway copies.

The walk-through for Aidan and Luke is `docs/TRIAL-GUIDE.md`.

**What was done: Money (9.9)**
- **Four pills, each with its total:** To collect, To pay, Commissions and Report.
- **To collect:** each balance has **Send link** (email, and text when the guest agreed)
  beside Copy pay link. With no email or texts on file, only Copy pay link.
- **To pay:**
  - **Send by Zelle** lists owners' Zelle pay (late ones first), then guests' hand
    refunds not sent yet.
  - **Mark sent** is one dialog for both
    (`features/owner-payouts/components/MarkSentButton.tsx`). The owner face's Record a
    payout dialog is gone.
  - **Waiting on a decision** has **Use $X** (the suggestion, saved in place) and Set.
  - **Problems** starts with **Stripe balance short** when the next run tops up more than
    KOS has in Stripe, with Open Stripe.
- **Hand refunds not sent yet** (13.4) are a `PENDING` refund. Cancel and refund saves an
  unticked Zelle, cash or check part that way, with its credit, and emails the guest
  nothing yet. Mark sent settles it and sends `guest.refund_issued`. Kept, KOS keeps and
  the owner-share suggestions leave a pending refund out (`keptCents`).
- **Report:** one month, by when its trips sail, as three statements side by side from
  `lg`: All trips, Owners' boats and KOS fleet, each from Guest pays down to KOS net. By
  region shows when more than one region is on. Then the month's trips, and **Export
  CSV** (`/admin/money/export?month=YYYY-MM`). It all comes from `tripEconomics`.
- **Today's KOS keeps chip** opens Report.
- **The owner face's Money** (`OwnerPayoutsPanel`): Next payout, a row per trip boat in
  the admin payout words (8.7, `features/owner-payouts/domain/admin-payout-words.ts`),
  Mark sent, Use $X or Set, and the payout history. KOS fleet's face reads **Kept by KOS**
  with this month's fleet figures and a link to Report.
- **The money card's Owner gets line** uses the same words after the trip, and "Decide
  owner pay" replaces "Waiting on a decision".

**What was done: commissions (8.3, 10.1 rows 34 and 35, open question 4)**
- **Migration `0093_commission_lock`** adds `commission.locked_at`, `payable_on` and
  `paid_via`.
- **One pure rule** keeps a trip's BROUGHT commission in step
  (`features/commissions/domain/commission-sync.ts`). `syncTripCommission` runs it on
  every stage move and every change of the trip's broker (since 2026-11-05, who the
  trip is assigned to):
  - **Booked:** a row with the broker's rate frozen on it. Its amount is an estimate,
    worked out again from KOS keeps on every read.
  - **Completed:** locked at KOS keeps then, payable the day after the trip.
  - **Cancelled:** locked at the cancel, payable the day after it (the default below).
  - **Lost, or back before booking:** an unpaid row is cancelled.
  - **A new broker** cancels the old broker's unpaid row and writes the new broker's at
    their own rate.
  - A paid row is never touched. A broker with no rate gets no row, and the card reads
    "No rate set".
- **Money > Commissions:**
  - **Payroll** for a month first, with month arrows, a total, and **Mark {month} paid**
    for each team broker.
  - Then a panel per broker: Team or Outside, their rate, Owed and Paid this year,
    **Mark paid** for an outside broker (Zelle), and a row per trip reading Estimate,
    Owed or Paid.
  - Only a locked commission on or after its payable day can be paid, and the paid-on
    day can't be in the future.
- **Events:** `commission.computed` when a rate is frozen, or a commission locks, is
  cancelled or goes back to an estimate (not when an estimate moves with the price), and
  `commission.paid` per trip.
- **The money card** reads "owed, payable Sun Nov 8" or "paid" once locked. The admin's
  line no longer says "estimate" then.

**What was done: the broker portal (section 5)**
- **Pills:** Trips, Calendar and Earnings, then search, + and the bell. Clients came
  between Trips and Calendar on 2026-11-05.
- **Trips:** their own leads and trips only, with no scope pills and no Assigned
  column (2026-11-03; it had Mine · Unassigned · All and Claim).
- **Calendar** (`/brokers/calendar`) is the admin's grid. Boat names don't link, and
  drag-to-block is off. Since 2026-11-05 everything that isn't theirs is one "Busy"
  with its hours (9.5); before, someone else's trip or hold read "Booked" or "Held".
- **Earnings** (`/brokers/earnings`): Owed to you, Paid this year, and Your rate (Paid
  by Zelle), then a row per trip, opening it while it's assigned to them.
- **Search** finds their own trips (by number, guest or boat) and leads. **+** is a
  round link to New trip or lead. **The bell** lists their rows in Now, Today and This
  week (only `BROKER_TYPES` since 2026-11-03).
- The money, commission and owner-payout doors refuse a broker (database tests).

**What was done: automation (section 10)**
- **A no is escalated (7.7.6).** After 4 working hours with nothing done, the tick's new
  `owner-declines` step emails every admin, once per no, and the Needs you row joins
  every admin's Mine.
- **10.1 row 2:** a marketplace lead is assigned to the staff member who last worked that
  guest (only an admin since 2026-11-05).
- **10.1 row 5:** the daily job's new `close-stale-leads` step closes a New or Replied
  lead as No answer after 21 days with no activity, or once its fixed date has passed.
- **A late job** (`job_missed`, built as `JOB_LATE`) is a System row. Settings >
  Automations shows each job's next run, with a Late chip.
- **The timeline's Auto and Owner chips (9.3),** on the trip page and every
  `ActivityTimeline` (the lead face, the person page, the owner face).
- **Holds read "Owner asked"** on Calendar, the boat page, and the owner's calendar and
  outlook. A Requested trip's hold wasn't on any calendar before.
- **A captain replaced or removed** in the picker gets `captain.trip_cancelled`, as when
  their boat is dropped.
- **The owner's Needs attention** also flags a live rate with no net ("Set what you
  earn", Owner role only) and a calendar whose last sync failed.

**What was done: wave 4's owner portal leftovers**
- **Open as owner** on the owner face (not KOS fleet): the owner's portal as its Owner
  sees it, for 2 hours, under a Read-only banner with Back to admin. The server refuses
  every write.
- **Download a monthly statement** on Earnings: the 1st's statement email as an `.html`
  file, for a month that's over.
- **Tell KOS** on the charter page and the answer link: the owner's words go on the trip's
  timeline (`trip.owner_reported_problem`), and the assigned person and
  `ADMIN_ALERT_EMAIL` are emailed.
- **The insurance policy is private:** a private ImageKit file, opened through
  `/api/boats/[id]/insurance`, which signs a 5-minute link for admins and the boat's
  owner people only.

**What was done: the other leftovers**
- **A region that's off refuses** new trips, leads and boats, and a boat moving into it
  or going live (`assertRegionTakesNew`).
- **Broker edits are in the history** (`broker.changed`), on the broker's person page.
- **Search by amount** reads every trip that can owe, 500 at a time, with no 400-trip or
  one-year limit.
- **The assistant** reads Trips' lanes and Next (`getPipeline`), Today's Next 7 days and
  Needs you.
- **Small ones:**
  - `attentionFlagsFor` lives in `features/trips/domain/attention.ts`.
  - The To go live checklist has a Done chip, not a tinted check circle.
  - The connected calendars' sync times wait for hydration.
  - The command-bar test uses the real + labels.
- **Database tests** for the owner portal's doors and the boat page's two reads.
- **ARCHITECTURE:** the folders of waves 1 to 5 (11.18), the region writer, the broker
  timeline, and commission rows in the lock order (section 2).

**Gone**
- `OwnerPayoutsPanel`'s due-now list and Record a payout dialog, and Money's own
  `MarkSentButton`
- `getTripsBoard`, `tripListFiltersSchema`, `features/trips/board.searchParams.ts` and
  `splitAttentionLabel`
- `shared/components/ui/alert.tsx` and `userService.isAssignableStaff` (`separator.tsx` and
  `skeleton.tsx` came back later)
- **Nothing to delete:** "Commissions only when above 0" isn't in the redesign's code.
  Commissions and Earnings show every commission, $0 included. The `/brokers/inquiries`
  redirect was done in wave 2.

**The interim decisions** (the lead's, for this wave)

| The spec | Wave 5 | Until |
|---|---|---|
| A cancelled trip's commission (open question 4) | The frozen rate on what KOS kept after refunds, locked at the cancel and payable the day after, worked out again until it's paid. A Lost trip pays none. | Aidan and Luke confirm (BUSINESS-RULES 2.6, Luke #20) |
| 4 working hours (7.7.6) | 9 AM to 6 PM in the team's zone (Eastern), every day, weekends included, since charters run on weekends | Aidan |
| Prove it (10.6) | Database tests on throwaway copies only. No real message, no cron call. | A smoke pass |
| Migrations | One, 0093, for commission locking | — |
| Out of scope | The owner contact and the owner's Contact details and Notifications; + → New owner; Fill nets' "Set by hand"; the extra code renames; Luke's list, moving boats, trip 1003's payout and the 7 boats with no rate; Undo after a Needs you action | Aidan, Luke |

**Where it differs from the spec**
- **Commissions**
  - The rate is frozen when the trip first reaches Reserved or Confirmed. Before
    Completed, the stored amount is only a snapshot: every read works it out again.
  - A Completed trip's commission is final: a later refund or cost change doesn't move
    it.
  - If another broker was already paid for bringing the trip, nothing new is written and
    staff settle it by hand.
  - Paying sends the broker no message. They see it in Earnings.
  - Mark paid takes no amount: it pays the listed commissions at what each comes to. Paid
    via comes from the broker (team brokers through payroll, the rest by Zelle).
  - A team broker's trips show as a total on the payroll row and as rows in their panel.
    That may count as duplication.
  - Changing one trip's rate from the commission dialog (8.3) isn't built. The dialog says
    the booked rate is kept.
- **Money**
  - Report's All trips column repeats the sum of the other two, which may count as
    duplication. A trip counts as KOS fleet only when every boat on it is KOS's.
  - The "Owed now" column on People > Owners stays, since 9.6 has it there. Only the
    owner face's due-now list moved.
  - A guest refund's Mark sent settles the whole refund; the amount can't change. Its
    confirmation number goes only on the timeline, since the refund table has no column
    for it.
  - A pending hand refund lowers the price at the cancel, as a pending card refund does.
    Paid still counts it until it's marked sent.
  - An owner payout's hold now dates a refund from the earlier of when it was made and
    when it went out, so marking a hand refund sent doesn't reopen Decide owner pay.
  - Before the trip, the money card keeps 8.1's words ("direct deposit · releases Sun
    Nov 8"). The admin payout words apply after it.
  - To pay asks Stripe for the balance only while that tab is open and the next run tops
    something up. A failure or a 4-second timeout means no warning, not a wrong one.
- **The broker portal**
  - Search has no amounts, people, owners or boats, and no Ask KOS: those read the whole
    company.
  - + is one link, since a broker has one action. The bell has no Mine or Everyone and no
    "Open Today".
  - Brokers have no Calendar owner filter, team brokers included (2026-11-03).
  - On Earnings, a row opens its trip while the trip is assigned to the broker. When a
    super admin moves the trip to someone else, its unpaid commission is cancelled and
    leaves the list; a paid one stays listed and doesn't open.
  - Earnings has no mockup. Its layout is the item's own.
- **Automation**
  - The escalation goes to every admin who isn't banned, not to `ADMIN_ALERT_EMAIL`, and
    adds no line to the timeline.
  - A late job shows only where crons run (Vercel production). Off production no job
    shows a next run and the page's top line says nothing runs on a schedule here, so
    the trial never shows a late job.
  - A flexible date never closes a lead by date.
  - "Stopped syncing" means the last sync failed. There's no check on how long ago it
    ran.
  - A message's Auto chip comes from a fixed list of templates only automation sends,
    since messages have no actor.
  - Owners see their own asks read "Owner asked" too.
- **The owner portal**
  - The statement is the email's HTML, saved as `kos-yachts-statement-YYYY-MM.html`, to
    print as a PDF. The app has no PDF library. The panel has no subtitle.
  - Tell KOS also works from `/o/[token]`. Its alert leaves out the owner's phone, which
    stays admins-only.
  - Open as owner keeps every control showing, as the owner sees them. Each save says
    "Open as owner is read-only. Nothing was saved."
  - The policy's column still holds the file's URL; the file itself is private.
- **The rest**
  - A broker edit is logged on the broker's login, or on the admin's when the broker has
    no login, with `data.brokerId`. Events have no broker column.
  - Search by amount still adds money up in code, and stops at 5 hits.
  - The assistant's `upcoming_departures` reads Next 7 days and takes no days; later
    dates go through `search_trips`.
  - The lead face already showed the budget once, in the money card. Only a comment said
    otherwise.

**What moved**
- **Not built, in no wave yet:**
  - To collect's Last reminder, and Paid but the dates were taken (13.3)
  - Stripe balance short as a daily bell row (10.1 row 33). It's only To pay's problem
    row.
  - Download statement on the admin's owner face
  - Tell KOS as a Needs you row
- **Waits on Aidan and Luke:** BACKLOG's "Waiting on Aidan" lists every decision,
  including the cancelled-trip commission.

---

## 14. Open questions

Aidan took the default for all six on 2026-10-25, and the build uses them. Luke can
still change any of them.

1. **Owner first on Ask boats.** Should the guest be able to pay only after the owner
   says yes, with the yes sending the quote by itself (no staff look) and no card hold?
   *Default: yes to all three. Staff can still tick "I already have the owner's OK".*
   **Decided (Aidan, 2026-10-25): the default.**
2. **The owner's answer window.** 24 hours for trips more than 7 days out, 8 hours for 2
   to 7 days, 2 hours inside 48 hours. One reminder halfway, texts only 8 AM–9 PM, the
   deadline at least 3 hours before the start, and the date held 2 hours past the
   deadline.
   *Default: as written. Luke can change the 24 in Settings.*
   **Decided (Aidan, 2026-10-25): the default.**
3. **Which owners get asked before each booking?**
   *Default: staff choose Ask or Pre-approved for each owner on the Set owner sheet as
   Luke's list goes in. Pre-approved for owners who leave the calendar to KOS; Ask for
   owners who use the boat themselves or take other bookings.*
   **Decided (Aidan, 2026-10-25): the default.** **Superseded (Luke's B33,
   2026-11-10):** every owner is asked about every booking; the setting is gone (7.1).
4. **Broker commissions: who, on what, how much, and when?**
   *Default:*
   - *only the broker who brought the trip earns, for now (worked commissions wait for
     Luke #16)*
   - *a % of KOS keeps, service fee included, as the code does today*
   - *a rate set per broker (the examples use 20%)*
   - *owed once the trip is booked, payable the day after it's done*
   - *outside brokers by Zelle; team brokers through payroll*

   **Decided (Aidan, 2026-10-25): the default.** **Then Luke (2026-11-02):** only a
   broker who brings their own client earns, and a broker's clients stay theirs. Built
   on 2026-11-05: the team never earns, and a trip's commission goes to the client's
   broker it's assigned to (BUSINESS-RULES 2.6, 5.2).
5. **KOS's own boats.** Who holds title to the 2 boats? And should fleet boats carry a
   fleet share net, so a broker earns on the margin as on any boat, instead of about 6
   times more (8.4)?
   *Default: Kings of the Sea Management LLC holds them, on the KOS fleet record; yes to
   a fleet share.*
   **Decided (Aidan, 2026-10-25): the default.**
6. **The cleaning fee.** Owner pay is the net only, so today KOS keeps the cleaning fee.
   *Default: KOS keeps it. Staff raise owner pay on a trip when the owner's crew cleans
   the boat.*
   **Decided (Aidan, 2026-10-25): the default.**

---

**Grounding** (all under `/Users/aidan/kos-app`)
- `shared/lib/constants/navigation-data.ts`
- `shared/admin/components/top-nav/NavPill.tsx`
- `shared/money/revenue.ts`, `shared/money/rates.ts`, `shared/money/lines.ts`,
  `shared/money/schedule.ts`
- `features/owner-accounts/owner-accounts.constants.ts` (`autoPayoutDate`),
  `features/owner-payouts/domain/payout-date.ts` (wave 0)
- `features/owner-payouts/use-cases/run-daily-payouts.flow.ts`
- `features/trips/use-cases/reserve-if-paid.ts`, `features/trips/use-cases/trip-helpers.ts`
  (`confirmIfReady`)
- `features/trips/domain/confirmation.ts`
- `features/owner-dashboard/owner-presentation.ts`,
  `features/owner-dashboard/queries/owner-charters.reads.ts`
- `database/schema/tables/{tripBoats,busyTimes,boats,ownerAccounts,brokers,commissions,appSettings}.table.ts`
- `shared/domain/values.ts`, `shared/domain/policy.ts`
- `features/jobs/registry.ts`
