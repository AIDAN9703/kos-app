-- Synthetic legacy rows for rehearsing the rebuild (SCHEMA §11). They're written against
-- the schema at 0083 (payment and owner_payout before 0084 renames them), so this runs
-- only on a throwaway branch made from redesign-base, before the rebuild group:
--
--   npm run db:rehearse -- --fixtures
--
-- Every id starts with f1f7 (the rest is an md5, so each is a valid uuid and easy to spot).
-- Times are relative to now(); "at(d, h)" is day d from today at hour h, UTC. The numbers
-- in the comments are what the rebuild must produce, and rebuild-fixtures-expect.sql checks
-- them after the rehearsal's run.

CREATE FUNCTION pg_temp.fx(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$f$ SELECT ('f1f7' || substr(md5('fixture:' || k), 5))::uuid $f$;
CREATE FUNCTION pg_temp.at(days integer, hours numeric) RETURNS timestamptz LANGUAGE sql STABLE AS
$f$ SELECT date_trunc('day', now()) + make_interval(days => days) + make_interval(secs => hours * 3600) $f$;
CREATE FUNCTION pg_temp.house() RETURNS uuid LANGUAGE sql STABLE AS
$f$ SELECT id FROM owner_account WHERE is_house $f$;

-- ---------------------------------------------------------------------------------------
-- People, owners, boats and rates

INSERT INTO "user" (id, email, username, role, name, first_name, last_name, email_verified, phone_number,
  stripe_customer_id, marketing_emails_enabled, created_at, updated_at) VALUES
  (pg_temp.fx('user:staff'), 'fixture.staff@example.com', 'fixture-staff', 'admin', 'Fixture Staff', 'Fixture', 'Staff',
   true, NULL, NULL, true, now() - interval '400 days', now() - interval '10 days'),
  (pg_temp.fx('user:broker'), 'fixture.broker@example.com', 'fixture-broker', 'customer,broker', 'Bo Broker', 'Bo', 'Broker',
   false, '+13055550100', NULL, true, now() - interval '350 days', now() - interval '10 days'),
  -- Booked signed in (customer rule 1) with a Stripe customer that a guest's payment also names.
  (pg_temp.fx('user:booker'), 'fixture.booker@example.com', 'fixture-booker', 'customer', 'Bea Booker', 'Bea', 'Booker',
   true, '305-555-0101', 'cus_fx_shared', true, now() - interval '300 days', now() - interval '20 days'),
  -- 22. Marketing off, no contact row: the customer is unsubscribed as of updated_at.
  (pg_temp.fx('user:unsub'), 'fixture.unsub@example.com', 'fixture-unsub', 'customer', 'Uma Unsub', 'Uma', 'Unsub',
   true, NULL, NULL, false, now() - interval '200 days', now() - interval '15 days'),
  -- 22. A contact who has an account.
  (pg_temp.fx('user:contact'), 'fixture.contact@example.com', 'fixture-contact', 'customer', 'Cora Contact', 'Cora', 'Contact',
   true, NULL, NULL, true, now() - interval '150 days', now() - interval '15 days'),
  -- Two users with one lowercased email: the verified one is linked, the other logged.
  (pg_temp.fx('user:dup-verified'), 'dup.guest@example.com', 'fixture-dup-1', 'customer', 'Dana Dup', 'Dana', 'Dup',
   true, NULL, NULL, true, now() - interval '220 days', now() - interval '30 days'),
  (pg_temp.fx('user:dup-booker'), 'Dup.Guest@example.com', 'fixture-dup-2', 'customer', 'Dana D', 'Dana', 'D',
   false, NULL, NULL, true, now() - interval '100 days', now() - interval '30 days'),
  (pg_temp.fx('user:crew'), 'fixture.crew@example.com', 'fixture-crew', 'crew', 'Cy Crew', 'Cy', 'Crew',
   false, NULL, NULL, true, now() - interval '100 days', now() - interval '30 days'),
  (pg_temp.fx('user:captain'), 'fixture.captain@example.com', 'fixture-captain', 'captain', 'Cap Tain', 'Cap', 'Tain',
   false, NULL, NULL, true, now() - interval '100 days', now() - interval '30 days');

INSERT INTO owner_account (id, name, kind, is_house, contact_email, payout_method, zelle_contact) VALUES
  (pg_temp.fx('owner:1'), 'Fixture Owner LLC', 'BUSINESS', false, 'fixture.owner@example.com', 'ZELLE', 'fixture.owner@example.com');

INSERT INTO boat (id, name, category, capacity, length_ft, features, active, owner_account_id, location, location_label,
  timezone, turnaround_minutes, markup_percent, cleaning_fee, advance_booking_days, instant_book) VALUES
  (pg_temp.fx('boat:main'), 'Fixture Miami One', 'YACHT', 12, 50, '{}', true, pg_temp.fx('owner:1'),
   ST_SetSRID(ST_MakePoint(-80.19, 25.77), 4326), 'Miami Beach Marina', 'America/New_York', 30, 20, 150.25, 2, true),
  (pg_temp.fx('boat:house'), 'Fixture Miami House', 'YACHT', 10, 40, '{}', true, pg_temp.house(),
   ST_SetSRID(ST_MakePoint(-80.18, 25.78), 4326), 'Bayside Marina', 'America/New_York', 30, NULL, NULL, NULL, false),
  (pg_temp.fx('boat:cal'), 'Fixture Calendar', 'YACHT', 10, 45, '{}', true, pg_temp.fx('owner:1'),
   ST_SetSRID(ST_MakePoint(-80.20, 25.76), 4326), 'Miami River', 'America/New_York', 30, 15, NULL, NULL, false),
  -- 19. No location and a label no rule knows, and one at 44°N: both deactivated.
  (pg_temp.fx('boat:venetian'), 'Fixture Venetian', 'YACHT', 8, 35, '{}', true, pg_temp.house(),
   NULL, 'Venetian Marina', 'America/New_York', 30, NULL, NULL, NULL, false),
  (pg_temp.fx('boat:north'), 'Fixture North', 'YACHT', 8, 35, '{}', true, pg_temp.house(),
   ST_SetSRID(ST_MakePoint(-72.5, 44.0), 4326), 'Hampton, NY', 'America/New_York', 30, NULL, NULL, NULL, false);

-- 11. A house boat with no net (nothing logged), and a non-house rate with no net (logged).
INSERT INTO boat_pricing_tier (id, boat_id, hours, price, name, is_active, is_default, owner_payout_cents) VALUES
  (pg_temp.fx('tier:main:4'), pg_temp.fx('boat:main'), 4, 960, 'Half day', true, true, 80000),      -- net + 20% = $960: not set by staff
  (pg_temp.fx('tier:main:8'), pg_temp.fx('boat:main'), 8, 1800.5, 'Full day', true, false, NULL),   -- rate_no_owner_net
  (pg_temp.fx('tier:main:48'), pg_temp.fx('boat:main'), 48, 3000, NULL, true, false, 200000),      -- DAY × 2
  (pg_temp.fx('tier:main:168'), pg_temp.fx('boat:main'), 168, 9000, 'Week', false, false, 700000), -- WEEK × 1
  (pg_temp.fx('tier:house:4'), pg_temp.fx('boat:house'), 4, 800, 'Half day', true, true, NULL),
  (pg_temp.fx('tier:cal:4'), pg_temp.fx('boat:cal'), 4, 900, 'Half day', true, true, 70000);

INSERT INTO booking_group (id, name, created_by_id) VALUES
  (pg_temp.fx('group:1'), 'Fixture party', pg_temp.fx('user:staff')),
  (pg_temp.fx('group:15'), 'Fixture party with a dropped boat', pg_temp.fx('user:staff')),
  (pg_temp.fx('group:mixed'), 'Fixture mixed party', pg_temp.fx('user:staff'));

-- ---------------------------------------------------------------------------------------
-- Bookings

-- 1. A 2-boat group paid by one session (split rows), with one Stripe refund split across
--    both rows. RESERVED; one payment of 254776, one refund of 15000 with a 15000 credit;
--    two agents (multiple_agents), so the trip is brought by Agent A.
INSERT INTO booking (id, booking_type, booking_status, source, boat_id, owner_account_id, booking_group_id, pricing_tier_id,
  captain_user_id, assigned_admin_id, customer_name, customer_email, customer_phone, start_datetime, end_datetime,
  number_of_passengers, special_requests, occasion_type, add_ons, admin_notes, dropoff_location, published_at, public_token,
  confirmed_at, confirmed_by_user_id, sms_consent, created_at, updated_at) VALUES
  (pg_temp.fx('b:1a'), 'GENERAL_QUOTE', 'BOOKED', 'HOME_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), pg_temp.fx('group:1'),
   pg_temp.fx('tier:main:4'), pg_temp.fx('user:captain'), pg_temp.fx('user:staff'), 'Pat Party', 'pat.party@example.com', '+1 305 555 0110',
   pg_temp.at(20, 14), pg_temp.at(20, 18), 10, 'Birthday cake on board', 'Birthday',
   '[{"name":"Jet Ski","unitPrice":250,"quantity":2},{"name":"Champagne","unitPrice":100,"quantity":1,"isComplimentary":true}]',
   'VIP, call before', 'Pier 5', now() - interval '9 days', pg_temp.fx('token:1a'), now() - interval '8 days', pg_temp.fx('user:staff'),
   true, now() - interval '12 days', now() - interval '8 days'),
  (pg_temp.fx('b:1b'), 'GENERAL_QUOTE', 'BOOKED', 'HOME_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), pg_temp.fx('group:1'),
   NULL, NULL, pg_temp.fx('user:staff'), 'Pat Party', 'pat.party@example.com', NULL,
   pg_temp.at(20, 14), pg_temp.at(20, 18), 8, 'Birthday cake on board', 'Birthday', NULL,
   NULL, NULL, now() - interval '9 days', pg_temp.fx('token:1b'), now() - interval '8 days', pg_temp.fx('user:staff'),
   false, now() - interval '11 days', now() - interval '8 days');

-- 15. A cancelled boat inside a sold group, with its money kept: RESERVED, and a
--     "Kept from" line of 31197 on the removed trip boat.
INSERT INTO booking (id, booking_type, booking_status, source, boat_id, owner_account_id, booking_group_id, customer_name,
  customer_email, start_datetime, end_datetime, number_of_passengers, cancelled_at, cancellation_reason, cancelled_by,
  created_at, updated_at) VALUES
  (pg_temp.fx('b:15a'), 'BOAT_REQUEST', 'BOOKED', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), pg_temp.fx('group:15'),
   'Drew Dropped', 'drew.dropped@example.com', pg_temp.at(25, 10), pg_temp.at(25, 14), 6, NULL, NULL, NULL,
   now() - interval '14 days', now() - interval '7 days'),
  (pg_temp.fx('b:15b'), 'BOAT_REQUEST', 'CANCELLED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), pg_temp.fx('group:15'),
   'Drew Dropped', 'drew.dropped@example.com', pg_temp.at(25, 10), pg_temp.at(25, 14), 4, now() - interval '2 days',
   'Guest changed plans', pg_temp.fx('user:staff'), now() - interval '13 days', now() - interval '2 days');

-- Completed trips. 2a–2c and 3: disputes. 4–6: refunds. 12: the old spreadsheet. 18: paid
-- before the app tracked payments (C1 is filled; C2 ended after the cutoff and stays owing).
INSERT INTO booking (id, booking_type, booking_status, source, boat_id, owner_account_id, user_id, customer_name,
  customer_email, customer_phone, start_datetime, end_datetime, number_of_passengers, confirmed_at, sms_consent,
  created_at, updated_at) VALUES
  (pg_temp.fx('b:d1'), 'INSTANT_BOOK', 'COMPLETED', 'WEBSITE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), NULL,
   'Ola Open', 'dispute.open@example.com', NULL, pg_temp.at(-40, 14), pg_temp.at(-40, 18), 4, now() - interval '41 days', false,
   now() - interval '42 days', now() - interval '40 days'),
  (pg_temp.fx('b:d2'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), NULL,
   'Will Won', 'dispute.won@example.com', NULL, pg_temp.at(-35, 14), pg_temp.at(-35, 18), 4, NULL, false,
   now() - interval '37 days', now() - interval '35 days'),
  (pg_temp.fx('b:d3'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Lou Lost', 'dispute.lost@example.com', NULL, pg_temp.at(-33, 14), pg_temp.at(-33, 18), 4, NULL, false,
   now() - interval '34 days', now() - interval '33 days'),
  (pg_temp.fx('b:d4'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Quinn Quiet', 'chargeback.quiet@example.com', NULL, pg_temp.at(-31, 14), pg_temp.at(-31, 18), 4, NULL, false,
   now() - interval '32 days', now() - interval '31 days'),
  (pg_temp.fx('b:r1'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Ray Refunded', 'refunded.whole@example.com', NULL, pg_temp.at(-50, 14), pg_temp.at(-50, 18), 4, NULL, false,
   now() - interval '52 days', now() - interval '50 days'),
  (pg_temp.fx('b:r2'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Una Unkeyed', 'refund.unkeyed@example.com', NULL, pg_temp.at(-45, 14), pg_temp.at(-45, 18), 4, NULL, false,
   now() - interval '47 days', now() - interval '45 days'),
  (pg_temp.fx('b:r3'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Tess Twice', 'paid.twice@example.com', NULL, pg_temp.at(-29, 14), pg_temp.at(-29, 18), 4, NULL, false,
   now() - interval '30 days', now() - interval '29 days'),
  (pg_temp.fx('b:r4'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Stan Straddle', 'paid.extra@example.com', NULL, pg_temp.at(-28, 14), pg_temp.at(-28, 18), 4, NULL, false,
   now() - interval '29 days', now() - interval '28 days'),
  (pg_temp.fx('b:s1'), 'MANUAL', 'COMPLETED', 'PHONE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), NULL,
   'Sheila Sheet', 'sheet.agent@example.com', '786 555 0123', pg_temp.at(-60, 14), pg_temp.at(-60, 18), 8, NULL, false,
   now() - interval '62 days', now() - interval '60 days'),
  (pg_temp.fx('b:s2'), 'EXTERNAL_BOOKING', 'COMPLETED', 'ADMIN', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Gus Gmv', 'sheet.gmv@example.com', NULL, pg_temp.at(-70, 14), pg_temp.at(-70, 18), 8, NULL, false,
   now() - interval '72 days', now() - interval '70 days'),
  (pg_temp.fx('b:c1'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), pg_temp.fx('user:dup-booker'),
   'Dana D', 'dana.booking@example.com', NULL, pg_temp.at(-30, 10), pg_temp.at(-30, 14), 5, NULL, true,
   now() - interval '35 days', now() - interval '30 days'),
  (pg_temp.fx('b:c2'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Cal After', 'after.cutoff@example.com', NULL,
   '2026-10-22T04:00:00Z'::timestamptz + (now() - '2026-10-22T04:00:00Z'::timestamptz) / 2 - interval '2 hours',
   '2026-10-22T04:00:00Z'::timestamptz + (now() - '2026-10-22T04:00:00Z'::timestamptz) / 2, 5, NULL, false,
   now() - interval '3 days', now() - interval '1 hour'),
  -- Booked signed in, with another email on the booking: it still goes to the account's customer.
  (pg_temp.fx('b:bk1'), 'INSTANT_BOOK', 'COMPLETED', 'WEBSITE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), pg_temp.fx('user:booker'),
   'Bea Booker', 'different.email@example.com', NULL, pg_temp.at(-80, 14), pg_temp.at(-80, 18), 2, now() - interval '81 days', false,
   now() - interval '82 days', now() - interval '80 days'),
  -- A marketplace trip paid out by the platform: method MARKETPLACE.
  (pg_temp.fx('b:m2'), 'MARKETPLACE', 'COMPLETED', 'ADMIN', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), NULL,
   'Gia GetMyBoat', 'guest-77@reply.getmyboat.com', NULL, pg_temp.at(-90, 14), pg_temp.at(-90, 18), 6, NULL, false,
   now() - interval '95 days', now() - interval '90 days'),
  -- 18. Before the cutoff with a bank debit still clearing: the fill leaves it out (20000).
  --     And with a checkout left open: filled in full (25000). Both logged for staff.
  (pg_temp.fx('b:h1'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Hal Clearing', 'history.clearing@example.com', NULL, pg_temp.at(-55, 14), pg_temp.at(-55, 18), 4, NULL, false,
   now() - interval '57 days', now() - interval '55 days'),
  (pg_temp.fx('b:h2'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Hope Pending', 'history.pending@example.com', NULL, pg_temp.at(-57, 14), pg_temp.at(-57, 18), 4, NULL, false,
   now() - interval '59 days', now() - interval '57 days'),
  -- A Boatsetter trip priced with a fee: 0 bps from now on (marketplace_fee_zeroed), the old fee line kept.
  (pg_temp.fx('b:m3'), 'MARKETPLACE', 'COMPLETED', 'BOATSETTER', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Bo Setter', 'boatsetter.guest@example.com', NULL, pg_temp.at(-65, 14), pg_temp.at(-65, 18), 6, NULL, false,
   now() - interval '68 days', now() - interval '65 days'),
  -- A COMPLETED booking whose end is still ahead: booked for the stage, and logged.
  (pg_temp.fx('b:f1'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), NULL,
   'Fay Future', 'future.completed@example.com', NULL, pg_temp.at(65, 10), pg_temp.at(65, 14), 3, NULL, false,
   now() - interval '6 days', now() - interval '5 days');

-- 10, 16. Two future booked trips 15 minutes apart on a boat with 30 minutes' turnaround:
--     the first is fitted (turnaround_shortened). The second has $0: pay later.
INSERT INTO booking (id, booking_type, booking_status, source, boat_id, owner_account_id, customer_name, customer_email,
  customer_phone, start_datetime, end_datetime, number_of_passengers, created_at, updated_at) VALUES
  (pg_temp.fx('b:t10a'), 'BOAT_REQUEST', 'BOOKED', 'BOAT_PAGE', pg_temp.fx('boat:cal'), pg_temp.fx('owner:1'),
   'Tia Tight', 'tight.first@example.com', NULL, pg_temp.at(30, 10), pg_temp.at(30, 14), 6,
   now() - interval '10 days', now() - interval '9 days'),
  (pg_temp.fx('b:t10b'), 'MANUAL', 'BOOKED', 'PHONE', pg_temp.fx('boat:cal'), pg_temp.fx('owner:1'),
   'Tom Tight', 'tight.second@example.com', '+44 20 7946 0958', pg_temp.at(30, 14.25), pg_temp.at(30, 18), 6,
   now() - interval '9 days', now() - interval '8 days'),
  -- 16. Booked and paid, then refunded in full: nothing is paid, so pay later as well.
  (pg_temp.fx('b:rf'), 'BOAT_REQUEST', 'BOOKED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(),
   'Rhea Refunded', 'refunded.future@example.com', NULL, pg_temp.at(75, 10), pg_temp.at(75, 14), 4,
   now() - interval '12 days', now() - interval '6 days');

-- 13, 14, 17, 24. Proposals. P1: a bank debit clearing. P2: a PENDING session from today
-- and one from last week. P3: money on a future proposal, and a Payment Link row. P4: money
-- on a past proposal. Q1: published an hour ago (held). Q2: published 3 days ago (not held).
INSERT INTO booking (id, booking_type, booking_status, source, boat_id, owner_account_id, customer_name, customer_email,
  start_datetime, end_datetime, number_of_passengers, published_at, public_token, first_contacted_at, created_at, updated_at) VALUES
  (pg_temp.fx('b:p1'), 'GENERAL_QUOTE', 'PROPOSED', 'HOME_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'),
   'Bree Bank', 'bank.debit@example.com', pg_temp.at(45, 10), pg_temp.at(45, 14), 4, now() - interval '5 days',
   pg_temp.fx('token:p1'), NULL, now() - interval '6 days', now() - interval '4 days'),
  (pg_temp.fx('b:p2'), 'BOAT_REQUEST', 'PROPOSED', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'),
   'Pete Pending', 'pending.sessions@example.com', pg_temp.at(50, 10), pg_temp.at(50, 14), 4, now() - interval '2 days 1 hour',
   pg_temp.fx('token:p2'), NULL, now() - interval '8 days', now() - interval '1 hour'),
  (pg_temp.fx('b:p3'), 'BOAT_REQUEST', 'PROPOSED', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'),
   'Paula Paid', 'paid.future@example.com', pg_temp.at(60, 10), pg_temp.at(60, 14), 4, NULL,
   NULL, now() - interval '3 days', now() - interval '4 days', now() - interval '3 days'),
  (pg_temp.fx('b:p4'), 'BOAT_REQUEST', 'PROPOSED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(),
   'Pam Past', 'paid.past@example.com', pg_temp.at(-20, 10), pg_temp.at(-20, 14), 4, now() - interval '30 days',
   pg_temp.fx('token:p4'), NULL, now() - interval '31 days', now() - interval '25 days'),
  (pg_temp.fx('b:q1'), 'GENERAL_QUOTE', 'PROPOSED', 'HOME_PAGE', pg_temp.fx('boat:cal'), pg_temp.fx('owner:1'),
   'Quincy Fresh', 'quote.fresh@example.com', pg_temp.at(35, 10), pg_temp.at(35, 14), 4, now() - interval '1 hour',
   pg_temp.fx('token:q1'), now() - interval '1 hour', now() - interval '2 days', now() - interval '1 hour'),
  (pg_temp.fx('b:q2'), 'BOAT_REQUEST', 'PROPOSED', 'BOAT_PAGE', pg_temp.fx('boat:cal'), pg_temp.fx('owner:1'),
   'Quentin Stale', 'quote.stale@example.com', pg_temp.at(36, 10), pg_temp.at(36, 14), 4, now() - interval '3 days',
   pg_temp.fx('token:q2'), NULL, now() - interval '4 days', now() - interval '3 days'),
  -- 13. A bank debit clearing on a proposal whose time T10a took: the hold is skipped, and
  --     the trip is paid, not reserved.
  (pg_temp.fx('b:p5'), 'BOAT_REQUEST', 'PROPOSED', 'BOAT_PAGE', pg_temp.fx('boat:cal'), pg_temp.fx('owner:1'),
   'Cleo Clash', 'clearing.clash@example.com', pg_temp.at(30, 11), pg_temp.at(30, 13), 4, now() - interval '2 days',
   NULL, NULL, now() - interval '3 days', now() - interval '2 days');

-- A mixed party: one boat booked, one only proposed, two customers. RESERVED, logged twice.
INSERT INTO booking (id, booking_type, booking_status, source, boat_id, owner_account_id, booking_group_id, customer_name,
  customer_email, start_datetime, end_datetime, number_of_passengers, created_at, updated_at) VALUES
  (pg_temp.fx('b:3a'), 'BOAT_REQUEST', 'BOOKED', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), pg_temp.fx('group:mixed'),
   'Max Mixed', 'mixed.one@example.com', pg_temp.at(70, 10), pg_temp.at(70, 14), 4, now() - interval '5 days', now() - interval '4 days'),
  (pg_temp.fx('b:3b'), 'BOAT_REQUEST', 'PROPOSED', 'BOAT_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), pg_temp.fx('group:mixed'),
   'Mia Mixed', 'mixed.two@example.com', pg_temp.at(70, 10), pg_temp.at(70, 14), 4, now() - interval '4 days', now() - interval '4 days');

-- 7, 8, 9, 23. Leads. M1: a marketplace relay lead with an inbound email; M1b the same with
-- a phone. 8a/8b: boat-page requests, future and past (8a's message becomes its trip's guest
-- notes). 9a: a general quote priced to PROPOSED (converted). 9b: a cancelled unpriced
-- quote. 9c: an archived inquiry with notes. 9d: a cancelled boat request with no price (an
-- inquiry). PH1: a blank email, a phone; PH2 the same number spelled another way.
INSERT INTO booking (id, booking_type, booking_status, source, boat_id, owner_account_id, customer_name, customer_email,
  customer_phone, start_datetime, end_datetime, preferred_date, preferred_time_of_day, requested_duration_days,
  number_of_passengers, customer_message, special_requests, budget_cents, occasion_type, destination, admin_notes,
  first_contacted_at, archived_at, cancelled_at, cancellation_reason, cancelled_by, assigned_admin_id, created_at, updated_at) VALUES
  (pg_temp.fx('b:m1'), 'MARKETPLACE', 'INQUIRY', 'ADMIN', NULL, NULL, 'Boatsetter Guest', 'guest-8812@reply.boatsetter.com',
   NULL, NULL, NULL, (now() + interval '15 days')::date, 'EVENING', NULL, 6, 'Looking for a sunset cruise', NULL, 150000, 'Sunset',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '1 day', now() - interval '1 day'),
  (pg_temp.fx('b:m1b'), 'MARKETPLACE', 'INQUIRY', 'OTHER', NULL, NULL, 'GetMyBoat Guest', 'guest-9001@relay.getmyboat.com',
   '786-555-0199', NULL, NULL, NULL, NULL, NULL, 0, 'Two hours, any boat', NULL, NULL, NULL, NULL, NULL,
   now() - interval '1 day', NULL, NULL, NULL, NULL, NULL, now() - interval '2 days', now() - interval '1 day'),
  (pg_temp.fx('b:8a'), 'BOAT_REQUEST', 'INQUIRY', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), 'Rae Request',
   'request.future@example.com', NULL, pg_temp.at(30, 15), pg_temp.at(30, 19), NULL, NULL, NULL, 5, 'Is it free?', NULL, NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '1 day', now() - interval '1 day'),
  (pg_temp.fx('b:8b'), 'BOAT_REQUEST', 'INQUIRY', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), 'Rex Request',
   'request.past@example.com', NULL, pg_temp.at(-12, 10), pg_temp.at(-12, 14), NULL, NULL, NULL, 5, NULL, NULL, NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '20 days', now() - interval '20 days'),
  (pg_temp.fx('b:9a'), 'GENERAL_QUOTE', 'PROPOSED', 'HOME_PAGE', pg_temp.fx('boat:house'), pg_temp.house(), 'Gail General',
   'quote.priced@example.com', NULL, pg_temp.at(40, 10), pg_temp.at(40, 14), NULL, NULL, NULL, 12, 'Bachelorette party',
   'Need a DJ', NULL, 'Bachelorette', NULL, NULL, now() - interval '3 days', NULL, NULL, NULL, NULL, pg_temp.fx('user:staff'),
   now() - interval '4 days', now() - interval '2 days'),
  (pg_temp.fx('b:9b'), 'GENERAL_QUOTE', 'CANCELLED', 'CONTACT_PAGE', NULL, NULL, 'Cass Cancelled', 'quote.cancelled@example.com',
   NULL, NULL, NULL, (now() + interval '10 days')::date, 'MORNING', NULL, 4, 'Price for 4 hours?', NULL, NULL, NULL, NULL, NULL,
   now() - interval '7 days', NULL, now() - interval '6 days', 'Went with another company', pg_temp.fx('user:staff'), NULL,
   now() - interval '8 days', now() - interval '6 days'),
  (pg_temp.fx('b:9c'), 'TERM_CHARTER', 'INQUIRY', 'TERM_CHARTER_PAGE', NULL, NULL, 'Archie Archived', 'term.archived@example.com',
   NULL, NULL, NULL, (now() + interval '90 days')::date, NULL, 7, 8, 'A week in the Bahamas', NULL, 5000000, NULL, 'Bahamas',
   'Called twice, no answer', NULL, now() - interval '2 days', NULL, NULL, NULL, NULL, now() - interval '30 days', now() - interval '2 days'),
  (pg_temp.fx('b:9d'), 'BOAT_REQUEST', 'CANCELLED', 'BOAT_PAGE', pg_temp.fx('boat:main'), pg_temp.fx('owner:1'), 'Pia Pricey',
   'too.expensive@example.com', NULL, pg_temp.at(33, 10), pg_temp.at(33, 14), NULL, NULL, NULL, 4, NULL, NULL, NULL, NULL, NULL,
   NULL, now() - interval '5 days', NULL, now() - interval '4 days', 'Too expensive for them', NULL, NULL,
   now() - interval '6 days', now() - interval '4 days'),
  (pg_temp.fx('b:ph1'), 'GENERAL_QUOTE', 'INQUIRY', 'PHONE', NULL, NULL, 'Phone Only', '', '(305) 555-0142', NULL, NULL,
   NULL, 'FLEXIBLE', NULL, 3, 'Called about Saturday', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
   now() - interval '3 hours', now() - interval '3 hours'),
  -- The same number spelled the E.164 way: one customer with PH1.
  (pg_temp.fx('b:ph2'), 'GENERAL_QUOTE', 'INQUIRY', 'PHONE', NULL, NULL, 'Phone Only', ' ', '+1 305 555 0142', NULL, NULL,
   NULL, NULL, NULL, 3, 'Called back about Sunday', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
   now() - interval '1 hour', now() - interval '1 hour');

-- ---------------------------------------------------------------------------------------
-- Pricing (total = base + captain + cleaning + add-ons + fee, unless noted)

INSERT INTO booking_pricing (booking_id, base_price_cents, captain_fee_cents, cleaning_fee_cents, service_fee_cents,
  service_fee_bps, service_fee_waived, deposit_amount_cents, total_amount_cents) VALUES
  (pg_temp.fx('b:1a'), 100000, NULL, 15000, 6584, 399, false, 50000, 171584),   -- + add-ons 50000 (and a free one)
  (pg_temp.fx('b:1b'), 80000, NULL, NULL, 3192, 399, false, 30000, 83192),
  (pg_temp.fx('b:15a'), 48000, NULL, NULL, 1915, 399, false, NULL, 49915),
  (pg_temp.fx('b:15b'), 30000, NULL, NULL, 1197, 399, false, NULL, 31197),
  (pg_temp.fx('b:d1'), 57700, NULL, NULL, 2300, NULL, false, NULL, 60000),      -- no bps: 10000 × 2300 / 57700 → 399
  (pg_temp.fx('b:d2'), 70000, NULL, NULL, 2793, 399, false, NULL, 72793),
  (pg_temp.fx('b:d3'), 50000, NULL, NULL, NULL, NULL, false, NULL, 50000),
  (pg_temp.fx('b:d4'), 40000, NULL, NULL, NULL, NULL, false, NULL, 40000),
  (pg_temp.fx('b:r1'), 30000, NULL, NULL, NULL, NULL, false, NULL, 30000),
  (pg_temp.fx('b:r2'), 40000, NULL, NULL, NULL, NULL, false, NULL, 40000),
  (pg_temp.fx('b:r3'), 20000, NULL, NULL, NULL, NULL, false, NULL, 20000),
  (pg_temp.fx('b:r4'), 20000, NULL, NULL, NULL, NULL, false, NULL, 20000),
  (pg_temp.fx('b:s1'), 100000, NULL, NULL, 3990, 399, true, NULL, 103990),       -- fee waived: the trip is 100000
  (pg_temp.fx('b:c1'), 70000, NULL, NULL, NULL, NULL, false, NULL, 70000),
  (pg_temp.fx('b:c2'), 60000, NULL, NULL, NULL, NULL, false, NULL, 60000),
  (pg_temp.fx('b:bk1'), 50000, NULL, NULL, 1995, 399, false, NULL, 51995),
  (pg_temp.fx('b:m2'), 80000, NULL, NULL, 0, 0, false, NULL, 80000),
  (pg_temp.fx('b:f1'), 40000, NULL, NULL, NULL, NULL, false, NULL, 40000),
  (pg_temp.fx('b:t10a'), 70000, 5000, NULL, 2992, 399, false, 20000, 77992),     -- with a captain fee
  (pg_temp.fx('b:t10b'), 50000, NULL, NULL, 0, 0, false, NULL, 50000),
  (pg_temp.fx('b:p1'), 38000, NULL, NULL, 1516, 399, false, 10000, 39516),
  (pg_temp.fx('b:p2'), 30000, NULL, NULL, 1197, 399, false, 10000, 31197),
  (pg_temp.fx('b:p3'), 9000, NULL, NULL, NULL, NULL, false, NULL, 10000),        -- 1000 the parts don't explain: an adjustment line
  (pg_temp.fx('b:p4'), 25000, NULL, NULL, NULL, NULL, false, NULL, 25000),
  (pg_temp.fx('b:q1'), 50000, NULL, NULL, 1880, 399, false, NULL, 47880),        -- 4000 under the parts: a discount line
  (pg_temp.fx('b:q2'), 45000, NULL, NULL, 1796, 399, false, NULL, 46796),
  (pg_temp.fx('b:3a'), 30000, NULL, NULL, NULL, NULL, false, NULL, 30000),
  (pg_temp.fx('b:3b'), 20000, NULL, NULL, NULL, NULL, false, NULL, 20000),
  (pg_temp.fx('b:9a'), 60000, NULL, NULL, 2394, 399, false, NULL, 62394),
  (pg_temp.fx('b:h1'), 30000, NULL, NULL, NULL, NULL, false, NULL, 30000),
  (pg_temp.fx('b:h2'), 25000, NULL, NULL, NULL, NULL, false, NULL, 25000),
  (pg_temp.fx('b:m3'), 50000, NULL, NULL, 1995, 399, false, NULL, 51995),
  (pg_temp.fx('b:rf'), 20000, NULL, NULL, NULL, NULL, false, NULL, 20000),
  (pg_temp.fx('b:p5'), 20000, NULL, NULL, NULL, NULL, false, NULL, 20000);

-- 12. The old spreadsheet: agents, commissions, paid_cents beyond the rows, a GMV-only
--     trip, a GMV that disagrees with the price, and a sent-to-owner copy that disagrees.
INSERT INTO booking_ops (booking_id, agent_code, commission_agent_cents, commission_kos_cents, commission_cents, paid_cents,
  client_paid, gmv_cents, sent_to_owner_cents, source_override, expense_cents) VALUES
  (pg_temp.fx('b:1a'), 'Agent A', 5000, 2500, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (pg_temp.fx('b:1b'), 'Agent B', NULL, NULL, 3000, NULL, NULL, NULL, NULL, 'Referral', NULL),
  (pg_temp.fx('b:s1'), 'Fixture Agent', 10000, 5000, NULL, 120000, true, 99999, 60000, NULL, 80000),
  (pg_temp.fx('b:s2'), ' fixture agent ', NULL, NULL, 9000, NULL, NULL, 90000, 1000, 'Getmyboat', NULL),
  -- An inquiry with a sheet row: no trip to carry it, so it's logged (inquiry_data_dropped).
  (pg_temp.fx('b:m1'), 'Agent A', 2000, NULL, NULL, NULL, NULL, 150000, NULL, NULL, NULL);

INSERT INTO booking_expense_line (id, booking_id, category, amount_cents, label, created_at, updated_at) VALUES
  (pg_temp.fx('e:1a:owner'), pg_temp.fx('b:1a'), 'OWNER_PAYOUT', 80000, NULL, now() - interval '9 days', now() - interval '8 days'),
  (pg_temp.fx('e:1a:dock'), pg_temp.fx('b:1a'), 'DOCKAGE', 2000, 'Slip fee', now() - interval '9 days', now() - interval '9 days'),
  (pg_temp.fx('e:s1:owner'), pg_temp.fx('b:s1'), 'OWNER_PAYOUT', 60000, NULL, now() - interval '61 days', now() - interval '61 days'),
  (pg_temp.fx('e:s1:captain'), pg_temp.fx('b:s1'), 'CAPTAIN', 15000, NULL, now() - interval '61 days', now() - interval '61 days'),
  (pg_temp.fx('e:s1:fuel'), pg_temp.fx('b:s1'), 'FUEL', 5000, 'Fuel top-up', now() - interval '61 days', now() - interval '61 days'),
  (pg_temp.fx('e:d2:owner'), pg_temp.fx('b:d2'), 'OWNER_PAYOUT', 40000, NULL, now() - interval '36 days', now() - interval '36 days'),
  (pg_temp.fx('e:15b:owner'), pg_temp.fx('b:15b'), 'OWNER_PAYOUT', 20000, NULL, now() - interval '12 days', now() - interval '3 days');

INSERT INTO booking_crew (id, booking_id, user_id, role, sort_order) VALUES
  (pg_temp.fx('crew:1a'), pg_temp.fx('b:1a'), pg_temp.fx('user:crew'), 'Deckhand', 0);

-- ---------------------------------------------------------------------------------------
-- Payments (the old ledger, at 0083 still called payment)

INSERT INTO payment (id, payable_type, payable_id, payment_type, amount_cents, status, payment_method_type,
  payment_method_detail, stripe_checkout_session_id, stripe_payment_intent_id, stripe_payment_link_id, stripe_customer_id,
  stripe_refund_id, refunded_payment_id, notes, processed_at, created_at) VALUES
  -- 1. One session, split across the two boats; one Stripe refund split the same way.
  (pg_temp.fx('pay:1a'), 'BOOKING', pg_temp.fx('b:1a'), 'FULL_PAYMENT', 171584, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_1', 'pi_fx_1', NULL, 'cus_fx_party', NULL, NULL, NULL, now() - interval '8 days', now() - interval '8 days 10 minutes'),
  (pg_temp.fx('pay:1b'), 'BOOKING', pg_temp.fx('b:1b'), 'FULL_PAYMENT', 83192, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_1', 'pi_fx_1', NULL, 'cus_fx_party', NULL, NULL, NULL, now() - interval '8 days', now() - interval '8 days 10 minutes'),
  (pg_temp.fx('ref:1a'), 'BOOKING', pg_temp.fx('b:1a'), 'REFUND', 10000, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   NULL, 'pi_fx_1', NULL, NULL, 're_fx_1', pg_temp.fx('pay:1a'), 'Goodwill for a late start', now() - interval '6 days', now() - interval '6 days'),
  (pg_temp.fx('ref:1b'), 'BOOKING', pg_temp.fx('b:1b'), 'REFUND', 5000, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   NULL, 'pi_fx_1', NULL, NULL, 're_fx_1', pg_temp.fx('pay:1b'), 'Goodwill for a late start', now() - interval '6 days', now() - interval '6 days'),
  -- 15. The dropped boat was paid on the same session; the money stayed.
  (pg_temp.fx('pay:15a'), 'BOOKING', pg_temp.fx('b:15a'), 'FULL_PAYMENT', 49915, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_15', 'pi_fx_15', NULL, NULL, NULL, NULL, NULL, now() - interval '7 days', now() - interval '7 days'),
  (pg_temp.fx('pay:15b'), 'BOOKING', pg_temp.fx('b:15b'), 'FULL_PAYMENT', 31197, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_15', 'pi_fx_15', NULL, NULL, NULL, NULL, NULL, now() - interval '7 days', now() - interval '7 days'),
  -- 2, 3. Disputes. D1's Stripe customer is the booker's too: the older customer keeps it.
  (pg_temp.fx('pay:d1'), 'BOOKING', pg_temp.fx('b:d1'), 'FULL_PAYMENT', 60000, 'CHARGEBACK', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_d1', 'pi_fx_d1', NULL, 'cus_fx_shared', NULL, NULL, NULL, now() - interval '41 days', now() - interval '41 days'),
  (pg_temp.fx('pay:d2'), 'BOOKING', pg_temp.fx('b:d2'), 'FULL_PAYMENT', 72793, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_d2', 'pi_fx_d2', NULL, NULL, NULL, NULL, NULL, now() - interval '36 days', now() - interval '36 days'),
  (pg_temp.fx('pay:d3'), 'BOOKING', pg_temp.fx('b:d3'), 'FULL_PAYMENT', 50000, 'CHARGEBACK', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_d3', 'pi_fx_d3', NULL, NULL, NULL, NULL, NULL, now() - interval '34 days', now() - interval '34 days'),
  (pg_temp.fx('pay:d4'), 'BOOKING', pg_temp.fx('b:d4'), 'FULL_PAYMENT', 40000, 'CHARGEBACK', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_d4', 'pi_fx_d4', NULL, NULL, NULL, NULL, NULL, now() - interval '32 days', now() - interval '32 days'),
  -- 4. REFUNDED with no refund rows: a synthesized refund of 30000, and a 30000 credit.
  (pg_temp.fx('pay:r1'), 'BOOKING', pg_temp.fx('b:r1'), 'FULL_PAYMENT', 30000, 'REFUNDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_r1', 'pi_fx_r1', NULL, NULL, NULL, NULL, NULL, now() - interval '51 days', now() - interval '51 days'),
  -- 5. Unkeyed refunds: one found by its intent, one inferred from the trip's only payment.
  (pg_temp.fx('pay:r2'), 'BOOKING', pg_temp.fx('b:r2'), 'FULL_PAYMENT', 40000, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_r2', 'pi_fx_r2', NULL, NULL, NULL, NULL, NULL, now() - interval '46 days', now() - interval '46 days'),
  (pg_temp.fx('ref:r2a'), 'BOOKING', pg_temp.fx('b:r2'), 'REFUND', 5000, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   NULL, 'pi_fx_r2', NULL, NULL, NULL, NULL, NULL, now() - interval '44 days', now() - interval '44 days'),
  (pg_temp.fx('ref:r2b'), 'BOOKING', pg_temp.fx('b:r2'), 'REFUND', 2000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, NULL, 'Part of the fuel back', now() - interval '43 days', now() - interval '43 days'),
  -- 6. Paid twice, refunded once: no credit. And a refund that straddles the overpayment: a 3000 credit.
  (pg_temp.fx('pay:r3a'), 'BOOKING', pg_temp.fx('b:r3'), 'FULL_PAYMENT', 20000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '30 days', now() - interval '30 days'),
  (pg_temp.fx('pay:r3b'), 'BOOKING', pg_temp.fx('b:r3'), 'FULL_PAYMENT', 20000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, NULL, 'Sent twice by mistake', now() - interval '29 days 12 hours', now() - interval '29 days 12 hours'),
  (pg_temp.fx('ref:r3'), 'BOOKING', pg_temp.fx('b:r3'), 'REFUND', 20000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, pg_temp.fx('pay:r3b'), NULL, now() - interval '29 days', now() - interval '29 days'),
  (pg_temp.fx('pay:r4a'), 'BOOKING', pg_temp.fx('b:r4'), 'FULL_PAYMENT', 20000, 'SUCCEEDED', 'MANUAL', 'Wire transfer',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '29 days', now() - interval '29 days'),
  (pg_temp.fx('pay:r4b'), 'BOOKING', pg_temp.fx('b:r4'), 'ADDITIONAL', 5000, 'SUCCEEDED', 'MANUAL', 'Cash',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '28 days 12 hours', now() - interval '28 days 12 hours'),
  (pg_temp.fx('ref:r4'), 'BOOKING', pg_temp.fx('b:r4'), 'REFUND', 8000, 'SUCCEEDED', 'MANUAL', 'Wire transfer',
   NULL, NULL, NULL, NULL, NULL, pg_temp.fx('pay:r4a'), NULL, now() - interval '28 days', now() - interval '28 days'),
  -- 12. Zelle for the waived-fee trip.
  (pg_temp.fx('pay:s1'), 'BOOKING', pg_temp.fx('b:s1'), 'FULL_PAYMENT', 100000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, NULL, 'Conf 88123', now() - interval '61 days', now() - interval '61 days'),
  (pg_temp.fx('pay:bk1'), 'BOOKING', pg_temp.fx('b:bk1'), 'FULL_PAYMENT', 51995, 'SUCCEEDED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_bk1', 'pi_fx_bk1', NULL, 'cus_fx_shared', NULL, NULL, NULL, now() - interval '81 days', now() - interval '81 days'),
  (pg_temp.fx('pay:m2'), 'BOOKING', pg_temp.fx('b:m2'), 'FULL_PAYMENT', 80000, 'SUCCEEDED', 'MANUAL', 'GetMyBoat payout',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '85 days', now() - interval '85 days'),
  (pg_temp.fx('pay:f1'), 'BOOKING', pg_temp.fx('b:f1'), 'FULL_PAYMENT', 40000, 'SUCCEEDED', 'MANUAL', 'Check',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '5 days', now() - interval '5 days'),
  (pg_temp.fx('pay:t10a'), 'BOOKING', pg_temp.fx('b:t10a'), 'FULL_PAYMENT', 77992, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '9 days', now() - interval '9 days'),
  -- 13. A bank debit still clearing on a proposal.
  (pg_temp.fx('pay:p1'), 'BOOKING', pg_temp.fx('b:p1'), 'FULL_PAYMENT', 39516, 'PROCESSING', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_p1', 'pi_fx_p1', NULL, 'cus_fx_bank', NULL, NULL, NULL, NULL, now() - interval '2 days'),
  -- 14. A PENDING session from today, and one from last week.
  (pg_temp.fx('pay:p2:today'), 'BOOKING', pg_temp.fx('b:p2'), 'FULL_PAYMENT', 31197, 'PENDING', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_p2_today', NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '1 hour'),
  (pg_temp.fx('pay:p2:old'), 'BOOKING', pg_temp.fx('b:p2'), 'DEPOSIT', 10000, 'PENDING', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_p2_old', NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '7 days'),
  -- 17. Money on a future proposal (paid, not reserved), with an old Payment Link row; and on a past one.
  (pg_temp.fx('pay:p3'), 'BOOKING', pg_temp.fx('b:p3'), 'DEPOSIT', 3000, 'SUCCEEDED', 'MANUAL', 'Cash',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '3 days', now() - interval '3 days'),
  (pg_temp.fx('pay:p3:link'), 'BOOKING', pg_temp.fx('b:p3'), 'PARTIAL', 7000, 'PENDING', 'STRIPE_LINK', NULL,
   NULL, NULL, 'plink_fx_p3', NULL, NULL, NULL, NULL, NULL, now() - interval '3 days'),
  (pg_temp.fx('pay:p4'), 'BOOKING', pg_temp.fx('b:p4'), 'DEPOSIT', 10000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '28 days', now() - interval '28 days'),
  -- 24. A failed checkout on the stale quote.
  (pg_temp.fx('pay:q2'), 'BOOKING', pg_temp.fx('b:q2'), 'FULL_PAYMENT', 46796, 'FAILED', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_q2', NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '2 days'),
  (pg_temp.fx('pay:3a'), 'BOOKING', pg_temp.fx('b:3a'), 'FULL_PAYMENT', 30000, 'SUCCEEDED', 'MANUAL', 'Cash',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '4 days', now() - interval '4 days'),
  (pg_temp.fx('pay:h1'), 'BOOKING', pg_temp.fx('b:h1'), 'PARTIAL', 10000, 'PROCESSING', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_h1', 'pi_fx_h1', NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '56 days'),
  (pg_temp.fx('pay:h2'), 'BOOKING', pg_temp.fx('b:h2'), 'FULL_PAYMENT', 25000, 'PENDING', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_h2', NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '58 days'),
  (pg_temp.fx('pay:m3'), 'BOOKING', pg_temp.fx('b:m3'), 'FULL_PAYMENT', 51995, 'SUCCEEDED', 'MANUAL', 'Boatsetter payout',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '60 days', now() - interval '60 days'),
  (pg_temp.fx('pay:rf'), 'BOOKING', pg_temp.fx('b:rf'), 'FULL_PAYMENT', 20000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '10 days', now() - interval '10 days'),
  (pg_temp.fx('ref:rf'), 'BOOKING', pg_temp.fx('b:rf'), 'REFUND', 20000, 'SUCCEEDED', 'MANUAL', 'Zelle',
   NULL, NULL, NULL, NULL, NULL, pg_temp.fx('pay:rf'), 'Guest asked for it back', now() - interval '6 days', now() - interval '6 days'),
  (pg_temp.fx('pay:p5'), 'BOOKING', pg_temp.fx('b:p5'), 'FULL_PAYMENT', 20000, 'PROCESSING', 'STRIPE_CHECKOUT', NULL,
   'cs_test_fx_p5', 'pi_fx_p5', NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '1 day');

-- 20. Old payouts: one HELD in the owner's Stripe account, one PAID OUTSIDE_APP (0083's
--     history), one Zelle PAID with no paid_at (filled from updated_at, and logged).
INSERT INTO owner_payout (id, owner_account_id, booking_id, amount_cents, method, status, stripe_transfer_id, payment_id,
  reference, paid_at, created_by_user_id, created_at, updated_at) VALUES
  (pg_temp.fx('payout:held'), pg_temp.fx('owner:1'), pg_temp.fx('b:1a'), 50000, 'STRIPE', 'HELD', 'tr_fx_held', pg_temp.fx('pay:1a'),
   NULL, NULL, NULL, now() - interval '8 days', now() - interval '8 days'),
  (pg_temp.fx('payout:outside'), pg_temp.fx('owner:1'), pg_temp.fx('b:s1'), 60000, 'OUTSIDE_APP', 'PAID', NULL, NULL,
   'Paid before the app tracked payouts', pg_temp.at(-60, 18), NULL, now() - interval '1 day', now() - interval '1 day'),
  (pg_temp.fx('payout:zelle'), pg_temp.fx('owner:1'), pg_temp.fx('b:d2'), 40000, 'ZELLE', 'PAID', NULL, NULL,
   'Zelle conf 5521', NULL, pg_temp.fx('user:staff'), now() - interval '34 days', now() - interval '34 days');

-- ---------------------------------------------------------------------------------------
-- History

-- 2. Dispute events: D1 opened (still open); D2 opened then won; D3 opened then lost.
INSERT INTO booking_event (id, booking_id, actor_type, actor_id, event_type, channel, display_message, content, metadata,
  previous_state, new_state, created_at) VALUES
  (pg_temp.fx('ev:d1:open'), pg_temp.fx('b:d1'), 'system', NULL, 'booking.dispute_opened', 'stripe',
   'Payment disputed by the customer''s bank ($600.00, fraudulent)', NULL,
   jsonb_build_object('disputeId', 'dp_fx_open', 'status', 'needs_response', 'amountCents', 60000, 'reason', 'fraudulent',
     'evidenceDueBy', to_char((now() + interval '5 days') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
   NULL, NULL, now() - interval '10 days'),
  (pg_temp.fx('ev:d2:open'), pg_temp.fx('b:d2'), 'system', NULL, 'booking.dispute_opened', 'stripe', NULL, NULL,
   jsonb_build_object('disputeId', 'dp_fx_won', 'status', 'needs_response', 'amountCents', 72793, 'reason', 'product_not_received'),
   NULL, NULL, now() - interval '20 days'),
  (pg_temp.fx('ev:d2:close'), pg_temp.fx('b:d2'), 'system', NULL, 'booking.dispute_closed', 'stripe',
   'Dispute closed: resolved in our favour', NULL,
   jsonb_build_object('disputeId', 'dp_fx_won', 'status', 'won', 'amountCents', 72793, 'reason', 'product_not_received'),
   NULL, NULL, now() - interval '5 days'),
  (pg_temp.fx('ev:d3:open'), pg_temp.fx('b:d3'), 'system', NULL, 'booking.dispute_opened', 'stripe', NULL, NULL,
   jsonb_build_object('disputeId', 'dp_fx_lost', 'status', 'needs_response', 'amountCents', 50000, 'reason', 'fraudulent'),
   NULL, NULL, now() - interval '25 days'),
  (pg_temp.fx('ev:d3:close'), pg_temp.fx('b:d3'), 'system', NULL, 'booking.dispute_closed', 'stripe', NULL, NULL,
   jsonb_build_object('disputeId', 'dp_fx_lost', 'status', 'lost', 'amountCents', 50000, 'reason', 'fraudulent'),
   NULL, NULL, now() - interval '4 days'),
  -- Ordinary timeline rows, on a trip and on an inquiry.
  (pg_temp.fx('ev:1a:updated'), pg_temp.fx('b:1a'), 'admin', pg_temp.fx('user:staff'), 'booking.updated', 'admin_portal',
   'Updated passengers', NULL, '{"fields":["numberOfPassengers"]}', '{"numberOfPassengers":8}', '{"numberOfPassengers":10}',
   now() - interval '9 days'),
  (pg_temp.fx('ev:1a:contact'), pg_temp.fx('b:1a'), 'admin', pg_temp.fx('user:staff'), 'booking.contact_logged', 'admin_portal',
   NULL, 'Called to confirm the cake', NULL, NULL, NULL, now() - interval '8 days'),
  (pg_temp.fx('ev:m1:created'), pg_temp.fx('b:m1'), 'system', NULL, 'lead.created', 'email', 'Lead from Boatsetter', NULL,
   '["not","an","object"]', NULL, NULL, now() - interval '1 day');

UPDATE booking_event SET contact_method = 'PHONE' WHERE id = pg_temp.fx('ev:1a:contact');

INSERT INTO booking_status_history (id, booking_id, from_status, to_status, changed_by_user_id, reason, metadata, created_at) VALUES
  (pg_temp.fx('h:1a'), pg_temp.fx('b:1a'), 'PROPOSED', 'BOOKED', NULL, 'Payment received', NULL, now() - interval '8 days'),
  (pg_temp.fx('h:1b'), pg_temp.fx('b:1b'), 'PROPOSED', 'BOOKED', NULL, 'Payment received', NULL, now() - interval '8 days'),
  (pg_temp.fx('h:p4'), pg_temp.fx('b:p4'), 'INQUIRY', 'PROPOSED', pg_temp.fx('user:staff'), NULL, '{"via":"admin"}', now() - interval '30 days'),
  (pg_temp.fx('h:9a'), pg_temp.fx('b:9a'), NULL, 'INQUIRY', NULL, NULL, NULL, now() - interval '4 days');

-- ---------------------------------------------------------------------------------------
-- Calendar: 21. A block over a booked trip (skipped and logged), a recurring block (its
-- stored occurrence only), a past block (ignored), and one that ends as it starts (skipped
-- and logged: busy_time_range would refuse it).

INSERT INTO boat_blocking (id, boat_id, start_time, end_time, blocking_type, reason, is_recurring, recurrence_pattern,
  created_by, created_at) VALUES
  (pg_temp.fx('block:over'), pg_temp.fx('boat:cal'), pg_temp.at(30, 13), pg_temp.at(30, 13.5), 'MAINTENANCE', 'Engine check',
   false, NULL, pg_temp.fx('user:staff'), now() - interval '2 days'),
  (pg_temp.fx('block:recurring'), pg_temp.fx('boat:cal'), pg_temp.at(42, 9), pg_temp.at(42, 17), 'ADMIN_BLOCK', 'Fleet day',
   true, '{"freq":"WEEKLY"}', pg_temp.fx('user:staff'), now() - interval '2 days'),
  (pg_temp.fx('block:owner'), pg_temp.fx('boat:main'), pg_temp.at(55, 9), pg_temp.at(55, 17), 'OWNER_USE', 'Owner''s family',
   false, NULL, NULL, now() - interval '2 days'),
  (pg_temp.fx('block:past'), pg_temp.fx('boat:main'), pg_temp.at(-5, 9), pg_temp.at(-5, 17), 'HOLIDAY', NULL,
   false, NULL, NULL, now() - interval '20 days'),
  (pg_temp.fx('block:empty'), pg_temp.fx('boat:main'), pg_temp.at(56, 10), pg_temp.at(56, 10), 'MAINTENANCE', 'Typo',
   false, NULL, NULL, now() - interval '1 day');

-- ---------------------------------------------------------------------------------------
-- Customers, the marketing list and leftovers

-- 22. An unsubscribed contact, a contact who has an account, a subscribed import, and a
--     relay address that can't be a customer email (skipped and logged).
INSERT INTO marketing_contact (id, email, first_name, last_name, source, user_id, unsubscribed_at, resend_contact_id,
  synced_at, created_at, updated_at) VALUES
  (pg_temp.fx('contact:unsub'), 'unsub.contact@example.com', 'Ursula', 'Gone', 'QuickBooks', NULL, now() - interval '30 days',
   'rc_fx_unsub', now() - interval '29 days', now() - interval '120 days', now() - interval '30 days'),
  (pg_temp.fx('contact:account'), 'fixture.contact@example.com', 'Cora', 'Contact', 'Accounts', pg_temp.fx('user:contact'), NULL,
   'rc_fx_account', now() - interval '1 day', now() - interval '140 days', now() - interval '1 day'),
  (pg_temp.fx('contact:import'), 'list.member@example.com', 'Liam', NULL, 'Boss list', NULL, NULL,
   NULL, NULL, now() - interval '60 days', now() - interval '60 days'),
  (pg_temp.fx('contact:booking'), 'quote.priced@example.com', NULL, NULL, 'Bookings', NULL, NULL,
   NULL, NULL, now() - interval '4 days', now() - interval '4 days'),
  (pg_temp.fx('contact:relay'), 'someone@reply.boatsetter.com', NULL, NULL, 'Boss list', NULL, NULL,
   NULL, NULL, now() - interval '60 days', now() - interval '60 days');

-- 7. The marketplace email behind M1; one for a converted quote; one for a boat request,
--    which has no inquiry to link (logged).
INSERT INTO inbound_email (id, message_id, from_address, to_address, subject, parse_status, deal_id, received_at) VALUES
  (pg_temp.fx('mail:m1'), '<fx-m1@boatsetter.com>', 'noreply@boatsetter.com', 'leads@in.kosyachts.com', 'New inquiry',
   'PARSED', pg_temp.fx('b:m1'), now() - interval '1 day'),
  (pg_temp.fx('mail:9a'), '<fx-9a@example.com>', 'quote.priced@example.com', 'leads@in.kosyachts.com', 'Bachelorette',
   'FALLBACK_LLM', pg_temp.fx('b:9a'), now() - interval '4 days'),
  (pg_temp.fx('mail:8a'), '<fx-8a@example.com>', 'request.future@example.com', 'leads@in.kosyachts.com', 'Is it free?',
   'PARSED', pg_temp.fx('b:8a'), now() - interval '1 day');

INSERT INTO review (id, type, booking_id, reviewer_id, reviewed_boat_id, rating, title, created_at, updated_at) VALUES
  (pg_temp.fx('review:c1'), 'BOAT', pg_temp.fx('b:c1'), pg_temp.fx('user:dup-booker'), pg_temp.fx('boat:house'), 5, 'Lovely day',
   now() - interval '29 days', now() - interval '29 days');

INSERT INTO marketing_campaign (id, name, subject, audience, created_at, updated_at) VALUES
  (pg_temp.fx('campaign:bookings'), 'Fixture: past guests', 'Come back', 'Bookings', now(), now()),
  (pg_temp.fx('campaign:list'), 'Fixture: the boss list', 'Hello', 'Boss list', now(), now()),
  (pg_temp.fx('campaign:all'), 'Fixture: everyone', 'News', 'ALL', now(), now());
