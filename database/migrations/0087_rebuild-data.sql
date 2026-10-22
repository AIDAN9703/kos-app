-- kos:tx-group rebuild
-- The data migration (SCHEMA §8–§9, then the late constraints of §7.2). Legacy bookings,
-- payments and payouts become customers, inquiries, trips, payments, refunds, disputes,
-- owner payouts, commissions, history and busy times.
--
-- It runs in one transaction with 0084–0086, so any RAISE rolls the whole rebuild back,
-- the renames included. Ids are kept or md5-derived (§8.1), every insert names its
-- conflict target, backfills skip rows that already match, and the log is keyed, so
-- running the data steps again changes nothing. now() is the transaction's start, the
-- same in every statement. Anything a person should look at becomes a rebuild_log row
-- (§10); real conflicts RAISE with the first 20 ids.
--
-- Helpers for this file only. pg_temp lives as long as the runner's session, and they're
-- dropped at the end.
CREATE OR REPLACE FUNCTION pg_temp.rb_relay(e text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  -- RELAY_ADDRESS_PATTERN in shared/domain/contact.ts, tested on the trimmed, lowercased address.
  SELECT lower(btrim(e)) ~ '@((reply|relay|inquiry)[a-z0-9.-]*|([a-z0-9-]+\.)*(boatsetter|getmyboat))\.[a-z]{2,}$'
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_email(e text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE WHEN nullif(btrim(e), '') IS NULL OR pg_temp.rb_relay(e) THEN NULL ELSE lower(btrim(e)) END
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_digits(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE WHEN length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) >= 7 THEN regexp_replace(p, '\D', '', 'g') END
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_phone(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  -- normalizePhone in shared/domain/contact.ts: E.164 when the number says enough, else as typed.
  SELECT CASE
    WHEN pg_temp.rb_digits(p) IS NULL THEN NULL
    WHEN btrim(p) LIKE '+%' THEN '+' || pg_temp.rb_digits(p)
    WHEN length(pg_temp.rb_digits(p)) = 10 THEN '+1' || pg_temp.rb_digits(p)
    WHEN length(pg_temp.rb_digits(p)) = 11 AND pg_temp.rb_digits(p) LIKE '1%' THEN '+' || pg_temp.rb_digits(p)
    ELSE btrim(p)
  END
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_phone_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  -- A phone customer's key: the E.164 digits when the number parses, so '305-555-0101' and
  -- '+1 305 555 0101' are one guest; else the digits as typed.
  SELECT CASE WHEN pg_temp.rb_phone(p) LIKE '+%' THEN regexp_replace(pg_temp.rb_phone(p), '\D', '', 'g') ELSE pg_temp.rb_digits(p) END
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_paid(uuid) RETURNS bigint LANGUAGE sql STABLE AS $f$
  -- A trip's paid, as ARCHITECTURE §3 defines it: SUCCEEDED payments − SUCCEEDED refunds − LOST
  -- disputes. Every migrated refund is of kind REFUND.
  SELECT coalesce((SELECT sum(p.amount_cents) FROM payment p WHERE p.trip_id = $1 AND p.state = 'SUCCEEDED'), 0)
    - coalesce((SELECT sum(f.amount_cents) FROM refund f JOIN payment p ON p.id = f.payment_id
                WHERE p.trip_id = $1 AND f.status = 'SUCCEEDED'), 0)
    - coalesce((SELECT sum(d.amount_cents) FROM dispute d JOIN payment p ON p.id = d.payment_id
                WHERE p.trip_id = $1 AND d.status = 'LOST'), 0)
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_channel(source text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  -- The channel an old booking source names; null for ADMIN, OTHER and none.
  SELECT CASE
    WHEN source IN ('WEBSITE', 'HOME_PAGE', 'BOAT_PAGE', 'CONTACT_PAGE', 'TERM_CHARTER_PAGE') THEN 'WEBSITE'
    WHEN source IN ('PHONE', 'INSTAGRAM', 'WHATSAPP', 'BOATSETTER', 'GETMYBOAT', 'BROKER') THEN source
  END
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_close_reason(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  -- An inquiry close reason read from free text (§8.6); null when the text says none.
  SELECT CASE
    WHEN t ~* 'spam' THEN 'SPAM'
    WHEN t ~* 'price|expensive|budget' THEN 'PRICE'
    WHEN t ~* 'elsewhere|another|competitor' THEN 'WENT_ELSEWHERE'
    WHEN t ~* 'avail|booked|sold|taken' THEN 'DATE_NOT_AVAILABLE'
    WHEN t ~* 'duplicate' THEN 'DUPLICATE'
    WHEN t ~* 'no (answer|response|reply)|ghost|unresponsive' THEN 'NO_ANSWER'
  END
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_cancel_reason(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE
    WHEN t ~* 'weather|storm|rain|wind' THEN 'WEATHER'
    WHEN t ~* 'boat|mechanic|engine|broke' THEN 'BOAT'
    WHEN t ~* 'guest|customer|client|changed' THEN 'GUEST'
    ELSE 'OTHER'
  END
$f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pg_temp.rb_check(what text, offenders text[]) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF cardinality(offenders) > 0 THEN
    RAISE EXCEPTION '%: %', what, array_to_string(offenders[1:20], ', ');
  END IF;
END
$f$;
--> statement-breakpoint

-- =======================================================================================
-- R0 Preconditions
-- =======================================================================================

-- Per-booking money, used by R0, R4 and R9 (§8.2).
CREATE TEMP TABLE rb_money ON COMMIT DROP AS
SELECT payable_id AS booking_id,
  coalesce(sum(amount_cents) FILTER (WHERE payment_type <> 'REFUND' AND status IN ('SUCCEEDED','REFUNDED','CHARGEBACK')), 0) AS received_cents,
  coalesce(sum(CASE WHEN payment_type = 'REFUND' THEN -amount_cents ELSE amount_cents END) FILTER (WHERE status = 'SUCCEEDED'), 0) AS kept_cents
FROM legacy_payment WHERE payable_type = 'BOOKING' GROUP BY payable_id;
--> statement-breakpoint
DO $r0$
BEGIN
  PERFORM pg_temp.rb_check('R0 money not in USD', ARRAY(
    SELECT 'booking_pricing ' || booking_id FROM booking_pricing WHERE currency <> 'USD'
    UNION ALL SELECT 'legacy_payment ' || id FROM legacy_payment WHERE currency <> 'USD'
    UNION ALL SELECT 'legacy_owner_payout ' || id FROM legacy_owner_payout WHERE currency <> 'USD'
    UNION ALL SELECT 'boat ' || b.id FROM boat b
      WHERE b.currency <> 'USD' AND EXISTS (SELECT 1 FROM booking k WHERE k.boat_id = b.id)));
  PERFORM pg_temp.rb_check('R0 proposed or sold booking without a boat or times', ARRAY(
    SELECT id::text FROM booking
    WHERE booking_status IN ('PROPOSED', 'BOOKED', 'COMPLETED')
      AND (boat_id IS NULL OR start_datetime IS NULL OR end_datetime IS NULL)
    ORDER BY 1));
  PERFORM pg_temp.rb_check('R0 money received on a booking without a boat or times', ARRAY(
    SELECT b.id::text FROM booking b JOIN rb_money m ON m.booking_id = b.id
    WHERE m.received_cents > 0 AND (b.boat_id IS NULL OR b.start_datetime IS NULL OR b.end_datetime IS NULL)
    ORDER BY 1));
END
$r0$;
--> statement-breakpoint

-- =======================================================================================
-- R1 Helper tables (dropped in 0088)
-- =======================================================================================

CREATE TABLE IF NOT EXISTS rebuild_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind text NOT NULL, ref_table text, ref_id text,
  detail jsonb, created_at timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
-- One row per (kind, ref): every log insert names it, so a second run adds nothing.
CREATE UNIQUE INDEX IF NOT EXISTS rebuild_log_key ON rebuild_log (kind, ref_table, ref_id) NULLS NOT DISTINCT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS rebuild_booking_map (
  booking_id uuid PRIMARY KEY,
  class text NOT NULL CHECK (class IN ('TRIP', 'INQUIRY')),
  trip_id uuid, inquiry_id uuid, converted_inquiry_id uuid,
  customer_id uuid NOT NULL,
  member_active boolean NOT NULL,          -- status <> CANCELLED
  received_cents bigint NOT NULL,          -- Σ charge rows SUCCEEDED | REFUNDED | CHARGEBACK
  kept_cents bigint NOT NULL);             -- old netPaidCents, unfloored: SUCCEEDED charges − SUCCEEDED refunds
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS rebuild_payment_map (
  legacy_id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('CHARGE', 'REFUND')),
  payment_id uuid, refund_id uuid);
--> statement-breakpoint

-- =======================================================================================
-- R2 Boats, regions, rates (§8.4)
-- =======================================================================================

-- The region, first match wins: a location box, else (no location) the label. No guess.
CREATE TEMP TABLE rb_boat_region ON COMMIT DROP AS
SELECT b.id, b.timezone::text AS timezone, b.location_label, r.region_id,
  CASE WHEN b.location IS NOT NULL THEN 'location' WHEN r.region_id IS NOT NULL THEN 'label' ELSE 'none' END AS method
FROM boat b
CROSS JOIN LATERAL (SELECT CASE
  WHEN b.location IS NOT NULL THEN CASE
    WHEN ST_Y(b.location) BETWEEN 24.0 AND 31.1 AND ST_X(b.location) BETWEEN -87.7 AND -79.9 THEN 'miami'
    WHEN ST_Y(b.location) BETWEEN 40.9 AND 42.1 AND ST_X(b.location) BETWEEN -73.8 AND -71.7 THEN 'connecticut'
    WHEN ST_Y(b.location) BETWEEN 41.0 AND 43.0 AND ST_X(b.location) BETWEEN -88.5 AND -86.5 THEN 'chicago'
    WHEN ST_Y(b.location) BETWEEN 34.5 AND 42.0 AND ST_X(b.location) BETWEEN 19.0 AND 30.0 THEN 'greece'
  END
  -- \y is a word boundary in Postgres regexes (\b would be a backspace).
  WHEN b.location_label ~* '(miami|florida|,\s*fl\y|lauderdale|key biscayne|bal harbou?r|haulover)' THEN 'miami'
  WHEN b.location_label ~* '(connecticut|,\s*ct\y|greenwich|stamford|norwalk|new haven|mystic)' THEN 'connecticut'
  WHEN b.location_label ~* '(chicago|,\s*il\y)' THEN 'chicago'
  WHEN b.location_label ~* '(greece|mykonos|athens|santorini)' THEN 'greece'
END AS region_id) r;
--> statement-breakpoint
UPDATE boat b SET region_id = r.region_id
FROM rb_boat_region r
WHERE r.id = b.id AND r.region_id IS NOT NULL AND b.region_id IS NULL;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'boat_region', 'boat', id::text,
  jsonb_build_object('region_id', region_id, 'method', method, 'timezone', timezone, 'location_label', location_label)
FROM rb_boat_region
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Boats outside the four regions, or with no location, are hidden until staff set a region (Luke #18).
WITH hidden AS (
  UPDATE boat SET active = false WHERE active AND region_id IS NULL
  RETURNING id, timezone::text AS timezone, location_label)
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'boat_deactivated_no_region', 'boat', id::text,
  jsonb_build_object('was_active', true, 'timezone', timezone, 'location_label', location_label)
FROM hidden
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'boat_currency_not_usd', 'boat', id::text, jsonb_build_object('currency', currency)
FROM boat WHERE currency <> 'USD'
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
UPDATE boat SET cleaning_fee_cents = round(cleaning_fee::numeric * 100)::bigint
WHERE cleaning_fee > 0 AND cleaning_fee_cents IS DISTINCT FROM round(cleaning_fee::numeric * 100)::bigint;
--> statement-breakpoint
UPDATE boat SET advance_notice_hours = advance_booking_days * 24
WHERE advance_booking_days > 0 AND advance_notice_hours IS DISTINCT FROM advance_booking_days * 24;
--> statement-breakpoint
-- Rates, same ids. (boat_id, hours) was unique, so (boat_id, unit, quantity) is too.
INSERT INTO boat_rate (id, boat_id, unit, quantity, owner_net_cents, guest_price_cents, guest_price_set_by_staff,
  label, description, is_active, sort_order, created_at, updated_at)
SELECT t.id, t.boat_id, s.unit, s.quantity, t.owner_payout_cents, s.guest_price_cents,
  -- Integer division on bigint: the guest price from the net, rounded up to $5 (rule 3.2).
  t.owner_payout_cents IS NULL
    OR s.guest_price_cents <> ((t.owner_payout_cents * (100 + coalesce(b.markup_percent, 15)) + 49999) / 50000) * 500,
  t.name, t.description, t.is_active,
  CASE WHEN t.is_default THEN 0 ELSE row_number() OVER (PARTITION BY t.boat_id ORDER BY t.hours, t.id) END,
  t.created_at, t.updated_at
FROM boat_pricing_tier t
JOIN boat b ON b.id = t.boat_id
CROSS JOIN LATERAL (SELECT
  CASE WHEN t.hours % 168 = 0 THEN 'WEEK' WHEN t.hours % 24 = 0 THEN 'DAY' ELSE 'HOUR' END AS unit,
  CASE WHEN t.hours % 168 = 0 THEN t.hours / 168 WHEN t.hours % 24 = 0 THEN t.hours / 24 ELSE t.hours END AS quantity,
  greatest(0, round(t.price::numeric * 100))::bigint AS guest_price_cents) s
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'rate_no_owner_net', 'boat_rate', r.id::text,
  jsonb_build_object('boat_id', b.id, 'boat', b.name, 'unit', r.unit, 'quantity', r.quantity)
FROM boat_rate r JOIN boat b ON b.id = r.boat_id JOIN owner_account oa ON oa.id = b.owner_account_id
WHERE NOT oa.is_house AND r.owner_net_cents IS NULL
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R3 Customers and brokers (§8.3)
-- =======================================================================================

-- Accounts that get a customer now: email-verified, or with a booking. When two share a
-- lowercased email, the verified one, then the oldest, is linked (email_rank 1).
CREATE TEMP TABLE rb_user ON COMMIT DROP AS
SELECT u.id, lower(btrim(u.email)) AS email, u.email_verified, u.created_at, u.updated_at,
  nullif(btrim(concat_ws(' ', btrim(u.first_name), btrim(u.last_name))), '') AS name,
  u.phone_number, nullif(btrim(u.stripe_customer_id), '') AS stripe_customer_id, u.marketing_emails_enabled,
  row_number() OVER (PARTITION BY lower(btrim(u.email)) ORDER BY u.email_verified DESC, u.created_at, u.id) AS email_rank
FROM "user" u
WHERE u.email_verified OR EXISTS (SELECT 1 FROM booking b WHERE b.user_id = u.id);
--> statement-breakpoint
-- Which customer each booking belongs to, first match wins.
CREATE TEMP TABLE rb_customer_of_booking ON COMMIT DROP AS
SELECT b.id AS booking_id, k.kind, k.key, md5('customer:' || k.kind || ':' || k.key)::uuid AS customer_id,
  u.id IS NOT NULL AS via_user, coalesce(pg_temp.rb_relay(b.customer_email), false) AS relay
FROM booking b
LEFT JOIN "user" u ON u.id = b.user_id
CROSS JOIN LATERAL (SELECT
  CASE
    WHEN u.id IS NOT NULL THEN 'email'
    WHEN pg_temp.rb_email(b.customer_email) IS NOT NULL THEN 'email'
    WHEN pg_temp.rb_digits(b.customer_phone) IS NOT NULL THEN 'phone'
    ELSE 'booking'
  END AS kind,
  CASE
    WHEN u.id IS NOT NULL THEN lower(btrim(u.email))
    WHEN pg_temp.rb_email(b.customer_email) IS NOT NULL THEN pg_temp.rb_email(b.customer_email)
    WHEN pg_temp.rb_digits(b.customer_phone) IS NOT NULL THEN pg_temp.rb_phone_key(b.customer_phone)
    ELSE b.id::text
  END AS key) k;
--> statement-breakpoint
CREATE INDEX ON rb_customer_of_booking (customer_id);
--> statement-breakpoint
CREATE TEMP TABLE rb_contact ON COMMIT DROP AS
SELECT DISTINCT ON (pg_temp.rb_email(c.email)) pg_temp.rb_email(c.email) AS email,
  c.id, c.first_name, c.last_name, c.source, c.unsubscribed_at, c.resend_contact_id, c.synced_at, c.created_at
FROM marketing_contact c
WHERE pg_temp.rb_email(c.email) IS NOT NULL
ORDER BY pg_temp.rb_email(c.email), c.created_at, c.id;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'contact_skipped', 'marketing_contact', c.id::text, jsonb_build_object('email', c.email, 'source', c.source)
FROM marketing_contact c
WHERE NOT EXISTS (SELECT 1 FROM rb_contact k WHERE k.id = c.id)
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Which customers exist: one row per id over the three sources.
CREATE TEMP TABLE rb_customer ON COMMIT DROP AS
WITH k AS (
  SELECT DISTINCT md5('customer:' || kind || ':' || key)::uuid AS id, kind, key FROM (
    SELECT 'email' AS kind, email AS key FROM rb_user
    UNION SELECT kind, key FROM rb_customer_of_booking
    UNION SELECT 'email', email FROM rb_contact) s)
SELECT k.id, k.kind, k.key,
  CASE WHEN k.kind = 'email' THEN k.key END AS email,
  u.id AS user_id,
  coalesce(u.name, latest.name, nullif(btrim(concat_ws(' ', btrim(ct.first_name), btrim(ct.last_name))), ''),
    CASE WHEN k.kind = 'email' THEN nullif(split_part(k.key, '@', 1), '') END, 'Guest') AS name,
  coalesce(pg_temp.rb_phone(u.phone_number), latest.phone) AS phone,
  latest.relay_email,
  -- The contact's list, then 'booking', then 'account'. The auto-added lists keep their
  -- meaning, as campaign audiences do (R13).
  CASE
    WHEN ct.id IS NOT NULL THEN CASE ct.source WHEN 'Accounts' THEN 'account' WHEN 'Bookings' THEN 'booking' ELSE 'import:' || ct.source END
    WHEN bk.n > 0 THEN 'booking'
    ELSE 'account'
  END AS source,
  coalesce(u.stripe_customer_id, latest.stripe_customer_id) AS stripe_customer_id,
  CASE WHEN ct.id IS NOT NULL AND ct.unsubscribed_at IS NULL THEN ct.created_at END AS marketing_consent_at,
  CASE WHEN ct.id IS NOT NULL AND ct.unsubscribed_at IS NULL THEN 'legacy:' || ct.source END AS marketing_consent_source,
  coalesce(ct.unsubscribed_at,
    CASE WHEN ct.id IS NULL AND u.marketing_emails_enabled = false THEN u.updated_at END) AS marketing_unsubscribed_at,
  bk.sms_consent_at,
  ct.resend_contact_id, ct.synced_at AS resend_synced_at,
  least(accounts.created_at, bk.created_at, ct.created_at) AS created_at
FROM k
LEFT JOIN rb_user u ON k.kind = 'email' AND u.email = k.key AND u.email_rank = 1
LEFT JOIN rb_contact ct ON k.kind = 'email' AND ct.email = k.key
LEFT JOIN LATERAL (SELECT min(x.created_at) AS created_at FROM rb_user x WHERE k.kind = 'email' AND x.email = k.key) accounts ON true
LEFT JOIN LATERAL (
  SELECT count(*) AS n, min(b.created_at) AS created_at, min(b.created_at) FILTER (WHERE b.sms_consent) AS sms_consent_at
  FROM rb_customer_of_booking c JOIN booking b ON b.id = c.booking_id WHERE c.customer_id = k.id) bk ON true
LEFT JOIN LATERAL (
  SELECT
    (array_agg(nullif(btrim(b.customer_name), '') ORDER BY b.created_at DESC, b.id DESC)
      FILTER (WHERE nullif(btrim(b.customer_name), '') IS NOT NULL))[1] AS name,
    (array_agg(pg_temp.rb_phone(b.customer_phone) ORDER BY b.created_at DESC, b.id DESC)
      FILTER (WHERE pg_temp.rb_phone(b.customer_phone) IS NOT NULL))[1] AS phone,
    (array_agg(lower(btrim(b.customer_email)) ORDER BY b.created_at DESC, b.id DESC)
      FILTER (WHERE pg_temp.rb_relay(b.customer_email)))[1] AS relay_email,
    (SELECT lp.stripe_customer_id FROM legacy_payment lp JOIN rb_customer_of_booking c2 ON c2.booking_id = lp.payable_id
     WHERE c2.customer_id = k.id AND nullif(btrim(lp.stripe_customer_id), '') IS NOT NULL
     ORDER BY lp.created_at DESC, lp.id DESC LIMIT 1) AS stripe_customer_id
  FROM rb_customer_of_booking c JOIN booking b ON b.id = c.booking_id WHERE c.customer_id = k.id) latest ON true;
--> statement-breakpoint
-- A Stripe customer belongs to one customer: the oldest keeps it.
WITH ranked AS (
  SELECT id, stripe_customer_id,
    first_value(id) OVER (PARTITION BY stripe_customer_id ORDER BY created_at, id) AS kept_by
  FROM rb_customer WHERE stripe_customer_id IS NOT NULL),
cleared AS (
  UPDATE rb_customer c SET stripe_customer_id = NULL
  FROM ranked r WHERE r.id = c.id AND r.kept_by <> r.id
  RETURNING c.id, r.stripe_customer_id, r.kept_by)
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'stripe_customer_collision', 'customer', id::text,
  jsonb_build_object('stripe_customer_id', stripe_customer_id, 'kept_by_customer_id', kept_by)
FROM cleared
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO customer (id, name, email, phone, relay_email, user_id, source, stripe_customer_id,
  marketing_consent_at, marketing_consent_source, marketing_unsubscribed_at, sms_consent_at, sms_consent_source,
  resend_contact_id, resend_synced_at, created_at, updated_at)
SELECT id, name, email, phone, relay_email, user_id, source, stripe_customer_id,
  marketing_consent_at, marketing_consent_source, marketing_unsubscribed_at,
  sms_consent_at, CASE WHEN sms_consent_at IS NOT NULL THEN 'legacy:booking_form' END,
  resend_contact_id, resend_synced_at, created_at, now()
FROM rb_customer
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'duplicate_user_email', 'user', u.id::text,
  jsonb_build_object('email', u.email, 'linked_user_id', l.id)
FROM rb_user u JOIN rb_user l ON l.email = u.email AND l.email_rank = 1
WHERE u.email_rank > 1
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT CASE WHEN c.relay THEN 'relay_customer' ELSE 'customer_without_contact' END, 'booking', c.booking_id::text,
  jsonb_build_object('customer_id', c.customer_id, 'customer_email', b.customer_email, 'customer_phone', b.customer_phone)
FROM rb_customer_of_booking c JOIN booking b ON b.id = c.booking_id
WHERE c.kind = 'booking'
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Brokers: the team (users with the broker role), and each agent code on the old sheet.
INSERT INTO broker (id, user_id, name, email, phone, is_team, created_at, updated_at)
SELECT md5('broker:user:' || u.id)::uuid, u.id,
  coalesce(nullif(btrim(concat_ws(' ', btrim(u.first_name), btrim(u.last_name))), ''), nullif(btrim(u.name), ''), u.email),
  lower(btrim(u.email)), u.phone_number, true, u.created_at, now()
FROM "user" u
WHERE 'broker' = ANY (string_to_array(replace(u.role, ' ', ''), ','))
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO broker (id, name, is_team, created_at, updated_at)
SELECT md5('broker:agent:' || code)::uuid, name, false, created_at, now()
FROM (
  SELECT lower(btrim(agent_code)) AS code, min(btrim(agent_code)) AS name, min(created_at) AS created_at
  FROM booking_ops WHERE nullif(btrim(agent_code), '') IS NOT NULL GROUP BY 1) a
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R4 Classify every booking (§8.5)
-- =======================================================================================

INSERT INTO rebuild_booking_map (booking_id, class, trip_id, inquiry_id, customer_id, member_active, received_cents, kept_cents)
SELECT b.id,
  CASE WHEN c.has_slot AND (
         b.booking_status IN ('PROPOSED','BOOKED','COMPLETED')
      OR (b.booking_status = 'INQUIRY' AND b.booking_type IN ('BOAT_REQUEST','REQUEST','INSTANT_BOOK'))      -- boat-page requests
      OR (b.booking_status = 'CANCELLED' AND (coalesce(bp.total_amount_cents, 0) > 0 OR coalesce(m.received_cents, 0) > 0
          OR b.booking_group_id IS NOT NULL OR b.published_at IS NOT NULL
          OR EXISTS (SELECT 1 FROM booking_status_history h WHERE h.booking_id = b.id AND h.to_status IN ('PROPOSED','BOOKED','COMPLETED')))))
       THEN 'TRIP' ELSE 'INQUIRY' END,
  coalesce(b.booking_group_id, b.id), b.id, cust.customer_id, b.booking_status <> 'CANCELLED',
  coalesce(m.received_cents, 0), coalesce(m.kept_cents, 0)
FROM booking b
LEFT JOIN booking_pricing bp ON bp.booking_id = b.id
LEFT JOIN rb_money m ON m.booking_id = b.id
CROSS JOIN LATERAL (SELECT b.boat_id IS NOT NULL AND b.start_datetime IS NOT NULL AND b.end_datetime IS NOT NULL AS has_slot) c
JOIN rb_customer_of_booking cust ON cust.booking_id = b.id
ON CONFLICT (booking_id) DO NOTHING;
--> statement-breakpoint
-- Groups stay together: one trip member makes every member with a slot a trip boat.
UPDATE rebuild_booking_map m SET class = 'TRIP'
FROM booking b
WHERE b.id = m.booking_id AND m.class = 'INQUIRY' AND b.booking_group_id IS NOT NULL
  AND b.boat_id IS NOT NULL AND b.start_datetime IS NOT NULL AND b.end_datetime IS NOT NULL
  AND EXISTS (SELECT 1 FROM booking g JOIN rebuild_booking_map gm ON gm.booking_id = g.id
              WHERE g.booking_group_id = b.booking_group_id AND gm.class = 'TRIP');
--> statement-breakpoint
DO $r4$
BEGIN
  PERFORM pg_temp.rb_check('R4 slotless booking in a group that is a trip', ARRAY(
    SELECT b.id::text FROM booking b JOIN rebuild_booking_map m ON m.booking_id = b.id
    WHERE m.class = 'INQUIRY' AND b.booking_group_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM booking g JOIN rebuild_booking_map gm ON gm.booking_id = g.id
                  WHERE g.booking_group_id = b.booking_group_id AND gm.class = 'TRIP')
    ORDER BY 1));
END
$r4$;
--> statement-breakpoint
UPDATE rebuild_booking_map SET trip_id = NULL WHERE class = 'INQUIRY' AND trip_id IS NOT NULL;
--> statement-breakpoint
UPDATE rebuild_booking_map SET inquiry_id = NULL WHERE class = 'TRIP' AND inquiry_id IS NOT NULL;
--> statement-breakpoint
-- The trip boats, with the lead (earliest by created_at, id) and the order by start.
CREATE TEMP TABLE rb_member ON COMMIT DROP AS
SELECT m.booking_id, m.trip_id, m.customer_id, m.member_active AS active,
  m.member_active AND b.booking_status IN ('BOOKED', 'COMPLETED') AS sold,
  m.received_cents, m.kept_cents,
  (row_number() OVER (PARTITION BY m.trip_id ORDER BY b.start_datetime, b.id) - 1)::smallint AS boat_rank,
  row_number() OVER (PARTITION BY m.trip_id ORDER BY b.created_at, b.id) = 1 AS is_lead
FROM rebuild_booking_map m JOIN booking b ON b.id = m.booking_id
WHERE m.class = 'TRIP';
--> statement-breakpoint
CREATE INDEX ON rb_member (trip_id);
--> statement-breakpoint
UPDATE rebuild_booking_map m SET converted_inquiry_id = md5('inquiry:converted:' || m.trip_id)::uuid
FROM rb_member l JOIN booking lb ON lb.id = l.booking_id
WHERE l.is_lead AND l.trip_id = m.trip_id
  AND lb.booking_type IN ('GENERAL_QUOTE', 'TERM_CHARTER', 'MANUAL', 'MARKETPLACE')
  AND m.converted_inquiry_id IS DISTINCT FROM md5('inquiry:converted:' || m.trip_id)::uuid;
--> statement-breakpoint
-- Rule 6.5: never completed before it ends. Such a booking counts as booked for the stage.
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'future_completed', 'booking', b.id::text, jsonb_build_object('trip_id', mb.trip_id, 'ends_at', b.end_datetime)
FROM rb_member mb JOIN booking b ON b.id = mb.booking_id
WHERE b.booking_status = 'COMPLETED' AND b.end_datetime > now()
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Data on inquiry-class bookings that has no place on an inquiry. Commissions come from
-- trip boats only (R10), so an inquiry's old sheet row is kept here.
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'inquiry_data_dropped', 'booking', m.booking_id::text, jsonb_build_object(
    'total_amount_cents', bp.total_amount_cents,
    'expense_lines', (SELECT count(*) FROM booking_expense_line e WHERE e.booking_id = m.booking_id),
    'crew', (SELECT count(*) FROM booking_crew c WHERE c.booking_id = m.booking_id),
    'ops', CASE WHEN o.booking_id IS NOT NULL THEN jsonb_build_object('agentCode', o.agent_code, 'gmvCents', o.gmv_cents,
      'commissionCents', o.commission_cents, 'commissionAgentCents', o.commission_agent_cents,
      'commissionKosCents', o.commission_kos_cents, 'sourceOverride', o.source_override) END)
FROM rebuild_booking_map m
LEFT JOIN booking_pricing bp ON bp.booking_id = m.booking_id
LEFT JOIN booking_ops o ON o.booking_id = m.booking_id
WHERE m.class = 'INQUIRY' AND (bp.booking_id IS NOT NULL
  OR EXISTS (SELECT 1 FROM booking_expense_line e WHERE e.booking_id = m.booking_id)
  OR EXISTS (SELECT 1 FROM booking_crew c WHERE c.booking_id = m.booking_id)
  OR nullif(btrim(o.agent_code), '') IS NOT NULL OR o.gmv_cents IS NOT NULL OR o.commission_cents IS NOT NULL
  OR o.commission_agent_cents IS NOT NULL OR nullif(btrim(o.source_override), '') IS NOT NULL)
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R5, R6 Inquiries and trips (§8.6)
-- =======================================================================================

-- Each trip, worked out over its members. "Active" is status <> CANCELLED, "sold" an
-- active BOOKED or COMPLETED member, "future" end_datetime > now().
CREATE TEMP TABLE rb_trip ON COMMIT DROP AS
WITH agg AS (
  SELECT mb.trip_id,
    sum(mb.received_cents) AS received_cents,
    bool_or(mb.active) AS any_active,
    bool_or(mb.sold) AS any_sold,
    bool_or(mb.active AND NOT mb.sold) AS any_unsold_active,
    bool_or(mb.active AND b.end_datetime > now()) AS any_active_future,
    bool_or(mb.active AND b.booking_status = 'PROPOSED') AS any_proposed,
    bool_or(mb.active AND b.published_at IS NOT NULL) AS any_published,
    bool_or(b.archived_at IS NOT NULL) FILTER (WHERE mb.active) AS active_archived,
    bool_or(b.archived_at IS NOT NULL) AS any_archived,
    bool_and(b.booking_status = 'INQUIRY') FILTER (WHERE mb.active) AS only_requests,
    min(b.start_datetime) FILTER (WHERE mb.active) AS first_active_start,
    min(b.start_datetime) AS first_start,
    max(b.end_datetime) FILTER (WHERE mb.active) AS last_active_end,
    coalesce(max(b.cancelled_at), max(b.updated_at)) AS closed_at,
    min(b.created_at) AS created_at,
    max(b.updated_at) AS updated_at,
    count(DISTINCT mb.customer_id) AS customers,
    (array_agg(nullif(btrim(b.cancellation_reason), '') ORDER BY mb.is_lead DESC, b.created_at, b.id)
      FILTER (WHERE nullif(btrim(b.cancellation_reason), '') IS NOT NULL))[1] AS reason_text,
    -- The guest's own words: a trip with no converted inquiry has nowhere else to keep them.
    string_agg(DISTINCT nullif(concat_ws(E'\n\n', nullif(btrim(b.customer_message), ''), nullif(btrim(b.special_requests), '')), ''),
      E'\n\n') AS guest_notes,
    string_agg(nullif(concat_ws(E'\n', nullif(btrim(b.admin_notes), ''), 'Drop-off: ' || nullif(btrim(b.dropoff_location), '')), ''),
      E'\n\n' ORDER BY b.created_at, b.id) AS staff_notes
  FROM rb_member mb JOIN booking b ON b.id = mb.booking_id
  GROUP BY mb.trip_id),
ruled AS (
  SELECT a.*, CASE
    WHEN NOT a.any_active AND a.received_cents > 0 THEN 1
    WHEN NOT a.any_active THEN 2
    WHEN a.any_sold AND a.any_active_future THEN 3
    WHEN a.any_sold THEN 4
    WHEN a.any_proposed AND a.received_cents > 0 AND a.any_active_future THEN 5
    WHEN a.any_proposed AND a.received_cents > 0 THEN 6
    WHEN a.any_proposed AND (a.first_active_start < now() OR a.active_archived) THEN 7
    WHEN a.any_proposed AND a.any_published THEN 8
    WHEN a.any_proposed THEN 9
    WHEN a.only_requests AND (a.first_active_start < now() OR a.active_archived) THEN 10
    WHEN a.only_requests THEN 11
  END AS rule
  FROM agg a)
SELECT r.*, l.booking_id AS lead_id,
  CASE WHEN r.rule IN (1, 6) THEN 'CANCELLED' WHEN r.rule IN (2, 7, 10) THEN 'LOST' WHEN r.rule = 3 THEN 'RESERVED'
       WHEN r.rule = 4 THEN 'COMPLETED' WHEN r.rule IN (5, 8) THEN 'QUOTED' WHEN r.rule IN (9, 11) THEN 'REQUESTED' END AS stage,
  fee.priced_members, fee.waived_members
FROM ruled r JOIN rb_member l ON l.trip_id = r.trip_id AND l.is_lead
-- The members whose lines the trip gets (R8), and how many of those had the fee waived.
CROSS JOIN LATERAL (
  SELECT count(*) AS priced_members, count(*) FILTER (WHERE bp.service_fee_waived) AS waived_members
  FROM rb_member mb JOIN booking_pricing bp ON bp.booking_id = mb.booking_id
  WHERE mb.trip_id = r.trip_id AND (mb.active OR NOT r.any_active)) fee;
--> statement-breakpoint
DO $r6$
BEGIN
  PERFORM pg_temp.rb_check('R6 trip whose stage the rules do not decide', ARRAY(
    SELECT trip_id::text FROM rb_trip WHERE stage IS NULL ORDER BY 1));
END
$r6$;
--> statement-breakpoint
-- R5 Inquiries: every inquiry-class booking, and one converted inquiry per trip that began as one.
INSERT INTO inquiry (id, customer_id, channel, website_form, status, message, region_id, boat_id, preferred_date,
  preferred_time_of_day, duration_hours, duration_days, guest_count, occasion, destination, budget_cents,
  staff_user_id, first_replied_at, closed_at, closed_by_user_id, close_reason, close_note, created_at, updated_at)
SELECT q.id, m.customer_id,
  coalesce(pg_temp.rb_channel(b.source::text), CASE
    WHEN b.booking_type = 'MARKETPLACE' AND pg_temp.rb_relay(b.customer_email) AND b.customer_email ~* 'boatsetter' THEN 'BOATSETTER'
    WHEN b.booking_type = 'MARKETPLACE' AND pg_temp.rb_relay(b.customer_email) AND b.customer_email ~* 'getmyboat' THEN 'GETMYBOAT'
    ELSE 'OTHER' END),
  CASE b.source::text
    WHEN 'HOME_PAGE' THEN 'HOME' WHEN 'CONTACT_PAGE' THEN 'CONTACT' WHEN 'TERM_CHARTER_PAGE' THEN 'TERM_CHARTER'
    WHEN 'BOAT_PAGE' THEN 'BOAT_PAGE'
    WHEN 'WEBSITE' THEN CASE b.booking_type::text
      WHEN 'GENERAL_QUOTE' THEN 'HOME' WHEN 'TERM_CHARTER' THEN 'TERM_CHARTER' WHEN 'BOAT_REQUEST' THEN 'BOAT_PAGE' END
  END,
  st.status,
  nullif(concat_ws(E'\n\n', nullif(btrim(b.customer_message), ''), nullif(btrim(b.special_requests), '')), ''),
  bt.region_id, b.boat_id,
  coalesce(b.preferred_date, (b.start_datetime AT TIME ZONE coalesce(r.timezone, 'America/New_York'))::date),
  b.preferred_time_of_day,
  CASE WHEN (b.start_datetime AT TIME ZONE coalesce(r.timezone, 'America/New_York'))::date
          = (b.end_datetime AT TIME ZONE coalesce(r.timezone, 'America/New_York'))::date
       THEN nullif(round(extract(epoch FROM b.end_datetime - b.start_datetime) / 3600)::integer, 0) END,
  CASE WHEN b.requested_duration_days > 0 THEN b.requested_duration_days END,
  CASE WHEN b.number_of_passengers > 0 THEN b.number_of_passengers END,
  b.occasion_type, b.destination,
  CASE WHEN b.budget_cents >= 0 THEN b.budget_cents END,
  b.assigned_admin_id,
  CASE WHEN q.converted THEN coalesce(b.first_contacted_at, b.published_at) ELSE b.first_contacted_at END,
  CASE WHEN st.status = 'CLOSED' THEN coalesce(b.cancelled_at, b.archived_at, b.updated_at) END,
  CASE WHEN st.status = 'CLOSED' THEN b.cancelled_by END,
  CASE WHEN st.status = 'CLOSED' THEN coalesce(pg_temp.rb_close_reason(b.cancellation_reason),
    CASE WHEN b.archived_at IS NOT NULL AND nullif(btrim(b.cancellation_reason), '') IS NULL THEN 'NO_ANSWER' END, 'OTHER') END,
  CASE WHEN st.status = 'CLOSED' THEN nullif(btrim(b.cancellation_reason), '') END,
  b.created_at, b.updated_at
FROM (
  SELECT booking_id AS id, booking_id, false AS converted FROM rebuild_booking_map WHERE class = 'INQUIRY'
  UNION ALL
  SELECT m.converted_inquiry_id, t.lead_id, true
  FROM rb_trip t JOIN rebuild_booking_map m ON m.booking_id = t.lead_id WHERE m.converted_inquiry_id IS NOT NULL) q
JOIN booking b ON b.id = q.booking_id
JOIN rebuild_booking_map m ON m.booking_id = q.booking_id
LEFT JOIN boat bt ON bt.id = b.boat_id
LEFT JOIN region r ON r.id = bt.region_id
CROSS JOIN LATERAL (SELECT CASE
  WHEN q.converted THEN 'CONVERTED'
  WHEN b.archived_at IS NOT NULL OR b.booking_status = 'CANCELLED' THEN 'CLOSED'
  WHEN b.first_contacted_at IS NOT NULL THEN 'REPLIED'
  ELSE 'NEW' END AS status) st
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
-- R6 Trips.
INSERT INTO trip (id, number, customer_id, stage, booked_via, channel, inquiry_id, region_id, currency, staff_user_id,
  service_fee_bps, deposit_bps, balance_due_days, pay_later_reason, pay_later_set_at, occasion, guest_notes, staff_notes,
  no_show, confirmed_at, confirmed_by_user_id, completed_at, closed_at, closed_by_user_id, lost_reason, cancel_reason,
  close_note, created_by_user_id, created_at, updated_at)
SELECT t.trip_id,
  1000 + row_number() OVER (ORDER BY t.created_at, t.trip_id),
  lm.customer_id, t.stage,
  CASE lb.booking_type::text WHEN 'INSTANT_BOOK' THEN 'INSTANT_BOOK' WHEN 'BOAT_REQUEST' THEN 'REQUEST' WHEN 'REQUEST' THEN 'REQUEST' ELSE 'STAFF' END,
  ch.channel,
  lm.converted_inquiry_id, bt.region_id, 'USD', lb.assigned_admin_id,
  -- The fee line is rebuilt at this rate whenever priced lines change (ARCHITECTURE §3), so a
  -- trip that charged no fee keeps charging none.
  CASE
    WHEN ch.channel IN ('BOATSETTER', 'GETMYBOAT') THEN 0                        -- marketplace trips (§3, risk #29)
    WHEN t.priced_members > 0 AND t.waived_members = t.priced_members THEN 0     -- every fee was waived
    ELSE coalesce(lp.service_fee_bps,
      CASE WHEN lp.total_amount_cents > lp.service_fee_cents AND lp.service_fee_cents > 0
           THEN round(10000.0 * lp.service_fee_cents / (lp.total_amount_cents - lp.service_fee_cents))::integer END,
      399)
  END,
  dep.deposit_bps,
  1,   -- today's 24-hour terms, so no reminder fires early
  CASE WHEN t.rule = 3 AND t.received_cents = 0 THEN 'Marked booked before the rebuild, with no payment recorded' END,
  CASE WHEN t.rule = 3 AND t.received_cents = 0 THEN lb.updated_at END,
  lb.occasion_type, t.guest_notes, t.staff_notes,
  false,
  CASE WHEN t.rule = 4 THEN lb.confirmed_at END,
  CASE WHEN t.rule = 4 THEN lb.confirmed_by_user_id END,
  CASE WHEN t.rule = 4 THEN t.last_active_end END,
  CASE WHEN t.stage IN ('LOST', 'CANCELLED') THEN t.closed_at END,
  CASE WHEN t.rule IN (1, 2) THEN lb.cancelled_by END,
  CASE
    WHEN t.rule = 2 THEN coalesce(
      CASE pg_temp.rb_close_reason(t.reason_text) WHEN 'SPAM' THEN 'OTHER' WHEN 'DUPLICATE' THEN 'OTHER' ELSE pg_temp.rb_close_reason(t.reason_text) END,
      CASE WHEN t.first_start < now() OR t.any_archived THEN 'NO_ANSWER' END, 'OTHER')
    WHEN t.rule IN (7, 10) THEN 'NO_ANSWER'
  END,
  CASE WHEN t.rule = 1 THEN pg_temp.rb_cancel_reason(t.reason_text) WHEN t.rule = 6 THEN 'OTHER' END,
  CASE
    WHEN t.rule IN (1, 2) THEN t.reason_text
    WHEN t.rule = 6 THEN 'Paid, but the date was never secured (before the rebuild)'
    WHEN t.rule = 7 THEN 'Date passed before the rebuild'
  END,
  g.created_by_id, t.created_at, t.updated_at
FROM rb_trip t
JOIN booking lb ON lb.id = t.lead_id
JOIN rebuild_booking_map lm ON lm.booking_id = t.lead_id
JOIN boat bt ON bt.id = lb.boat_id
LEFT JOIN booking_pricing lp ON lp.booking_id = t.lead_id
LEFT JOIN booking_ops o ON o.booking_id = t.lead_id
LEFT JOIN booking_group g ON g.id = t.trip_id
CROSS JOIN LATERAL (SELECT CASE
    WHEN o.source_override ILIKE '%boatsetter%' THEN 'BOATSETTER'
    WHEN o.source_override ILIKE '%getmyboat%' THEN 'GETMYBOAT'
    WHEN o.source_override ILIKE '%instagram%' THEN 'INSTAGRAM'
    WHEN o.source_override ILIKE '%whatsapp%' THEN 'WHATSAPP'
    WHEN o.source_override ILIKE '%referr%' THEN 'REFERRAL'
    WHEN o.source_override ILIKE '%phone%' THEN 'PHONE'
    WHEN o.source_override ILIKE '%website%' OR o.source_override ILIKE '%direct%' THEN 'WEBSITE'
    -- As for its inquiry: a marketplace booking with no source is its marketplace's.
    WHEN pg_temp.rb_channel(lb.source::text) IS NULL AND lb.booking_type = 'MARKETPLACE'
      AND pg_temp.rb_relay(lb.customer_email) AND lb.customer_email ~* 'boatsetter' THEN 'BOATSETTER'
    WHEN pg_temp.rb_channel(lb.source::text) IS NULL AND lb.booking_type = 'MARKETPLACE'
      AND pg_temp.rb_relay(lb.customer_email) AND lb.customer_email ~* 'getmyboat' THEN 'GETMYBOAT'
    ELSE coalesce(pg_temp.rb_channel(lb.source::text), 'OTHER')
  END AS channel) ch
-- The deposit share of the active priced members; "pay in full" terms when none had one.
CROSS JOIN LATERAL (
  SELECT CASE WHEN sum(x.valid_deposit) > 0 AND sum(x.subtotal) > 0
              THEN least(10000, round(10000.0 * sum(x.valid_deposit) / sum(x.subtotal)))::integer
              ELSE 10000 END AS deposit_bps
  FROM (SELECT bp.total_amount_cents - coalesce(bp.service_fee_cents, 0) AS subtotal,
               CASE WHEN bp.deposit_amount_cents > 0 AND bp.deposit_amount_cents < bp.total_amount_cents - coalesce(bp.service_fee_cents, 0)
                    THEN bp.deposit_amount_cents ELSE 0 END AS valid_deposit
        FROM rb_member mb JOIN booking_pricing bp ON bp.booking_id = mb.booking_id
        WHERE mb.trip_id = t.trip_id AND mb.active) x) dep
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('trip', 'number'), greatest(1000, (SELECT max(number) FROM trip)));
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT kind, 'trip', trip_id::text, detail FROM (
  SELECT 'pay_later_migrated' AS kind, trip_id, jsonb_build_object('stage', stage) AS detail
  FROM rb_trip WHERE rule = 3 AND received_cents = 0
  UNION ALL
  SELECT 'mixed_member_statuses', trip_id, jsonb_build_object('stage', stage)
  FROM rb_trip WHERE any_sold AND any_unsold_active
  UNION ALL
  SELECT 'paid_not_reserved', trip_id, jsonb_build_object('stage', stage, 'received_cents', received_cents)
  FROM rb_trip WHERE rule IN (5, 6)
  UNION ALL
  SELECT 'multiple_customers_in_trip', trip_id, jsonb_build_object('customers', customers)
  FROM rb_trip WHERE customers > 1
  UNION ALL
  -- Fee rates the old rows didn't say outright (§8.6 takes the lead's).
  SELECT 'fee_waived_migrated', trip_id, jsonb_build_object('priced_members', priced_members)
  FROM rb_trip WHERE priced_members > 0 AND waived_members = priced_members
  UNION ALL
  SELECT 'mixed_fee_waiver', trip_id, jsonb_build_object('priced_members', priced_members, 'waived_members', waived_members)
  FROM rb_trip WHERE waived_members > 0 AND waived_members < priced_members
  UNION ALL
  SELECT 'marketplace_fee_zeroed', t.id, jsonb_build_object('channel', t.channel,
    'lead_service_fee_bps', lp.service_fee_bps, 'lead_service_fee_cents', lp.service_fee_cents)
  FROM trip t JOIN rb_trip r ON r.trip_id = t.id JOIN booking_pricing lp ON lp.booking_id = r.lead_id
  WHERE t.channel IN ('BOATSETTER', 'GETMYBOAT') AND (lp.service_fee_bps > 0 OR lp.service_fee_cents > 0)
  UNION ALL
  SELECT 'open_trip_without_region', t.id, jsonb_build_object('stage', t.stage)
  FROM trip t WHERE t.region_id IS NULL AND t.stage IN ('REQUESTED', 'QUOTED', 'RESERVED', 'CONFIRMED')) l
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R7 Trip boats (§8.7)
-- =======================================================================================

INSERT INTO trip_boat (id, trip_id, boat_id, owner_account_id, starts_at, ends_at, guest_count, pickup_location, rate_id,
  owner_pay_cents, owner_pay_set_at, captain_user_id, captain_cost_cents, owner_confirmed_at, owner_confirmed_by_user_id,
  removed_at, removed_by_user_id, removed_reason, sort_order, created_at, updated_at)
SELECT b.id, mb.trip_id, b.boat_id, coalesce(b.owner_account_id, bt.owner_account_id), b.start_datetime, b.end_datetime,
  CASE WHEN b.number_of_passengers > 0 THEN b.number_of_passengers ELSE 1 END,
  b.pickup_location,
  (SELECT r.id FROM boat_rate r WHERE r.id = b.pricing_tier_id),
  pay.owner_pay_cents, pay.owner_pay_set_at, b.captain_user_id, pay.captain_cost_cents,
  -- Only completed trips keep the confirmation: today's "confirmed" only meant the guest was emailed.
  CASE WHEN t.stage = 'COMPLETED' THEN b.confirmed_at END,
  CASE WHEN t.stage = 'COMPLETED' THEN b.confirmed_by_user_id END,
  CASE WHEN removed THEN coalesce(b.cancelled_at, b.updated_at) END,
  CASE WHEN removed THEN b.cancelled_by END,
  CASE WHEN removed THEN coalesce(nullif(btrim(b.cancellation_reason), ''), 'Cancelled before the rebuild') END,
  mb.boat_rank, b.created_at, b.updated_at
FROM rb_member mb
JOIN rb_trip t ON t.trip_id = mb.trip_id
JOIN booking b ON b.id = mb.booking_id
JOIN boat bt ON bt.id = b.boat_id
CROSS JOIN LATERAL (SELECT NOT mb.active AND t.any_active AS removed) rm
CROSS JOIN LATERAL (
  SELECT sum(e.amount_cents) FILTER (WHERE e.category = 'OWNER_PAYOUT') AS owner_pay_cents,
         max(e.updated_at) FILTER (WHERE e.category = 'OWNER_PAYOUT') AS owner_pay_set_at,
         sum(e.amount_cents) FILTER (WHERE e.category = 'CAPTAIN') AS captain_cost_cents
  FROM booking_expense_line e WHERE e.booking_id = b.id) pay
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO trip_boat_crew (id, trip_boat_id, user_id, role, sort_order, created_at)
SELECT c.id, c.booking_id, c.user_id, c.role, c.sort_order, c.created_at
FROM booking_crew c JOIN rebuild_booking_map m ON m.booking_id = c.booking_id AND m.class = 'TRIP'
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO legacy_quote_link (token, trip_id, created_at)
SELECT DISTINCT ON (b.public_token) b.public_token, m.trip_id, coalesce(b.published_at, b.created_at)
FROM booking b JOIN rebuild_booking_map m ON m.booking_id = b.id AND m.class = 'TRIP'
WHERE b.public_token IS NOT NULL
ORDER BY b.public_token, b.created_at
ON CONFLICT (token) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'inquiry_quote_link', 'booking', b.id::text, jsonb_build_object('token', b.public_token)
FROM booking b JOIN rebuild_booking_map m ON m.booking_id = b.id AND m.class = 'INQUIRY'
WHERE b.public_token IS NOT NULL
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R8 Lines and costs (§8.8)
-- =======================================================================================

-- A trip's lines come from its active members, or from all of them when none is active.
CREATE TEMP TABLE rb_line (
  id uuid PRIMARY KEY, trip_id uuid NOT NULL, booking_id uuid, trip_boat_id uuid, kind text NOT NULL, label text NOT NULL,
  quantity integer NOT NULL, unit_cents bigint NOT NULL, add_on_id uuid, rate_id uuid, sort_order smallint NOT NULL
) ON COMMIT DROP;
--> statement-breakpoint
CREATE TEMP TABLE rb_included ON COMMIT DROP AS
SELECT mb.booking_id, mb.trip_id, mb.boat_rank, bt.name AS boat_name, tb.rate_id
FROM rb_member mb JOIN rb_trip t ON t.trip_id = mb.trip_id
JOIN trip_boat tb ON tb.id = mb.booking_id JOIN boat bt ON bt.id = tb.boat_id
WHERE mb.active OR NOT t.any_active;
--> statement-breakpoint
-- Each included priced member's charter, captain, cleaning and add-ons.
INSERT INTO rb_line (id, trip_id, booking_id, trip_boat_id, kind, label, quantity, unit_cents, add_on_id, rate_id, sort_order)
SELECT md5('line:' || i.booking_id || ':charter')::uuid, i.trip_id, i.booking_id, i.booking_id, 'CHARTER',
  'Charter: ' || i.boat_name, 1, bp.base_price_cents, NULL::uuid, i.rate_id, i.boat_rank * 10
FROM rb_included i JOIN booking_pricing bp ON bp.booking_id = i.booking_id
UNION ALL
SELECT md5('line:' || i.booking_id || ':captain')::uuid, i.trip_id, i.booking_id, i.booking_id, 'OTHER',
  'Captain', 1, bp.captain_fee_cents, NULL::uuid, NULL::uuid, i.boat_rank * 10 + 1
FROM rb_included i JOIN booking_pricing bp ON bp.booking_id = i.booking_id WHERE bp.captain_fee_cents > 0
UNION ALL
SELECT md5('line:' || i.booking_id || ':cleaning')::uuid, i.trip_id, i.booking_id, i.booking_id, 'CLEANING',
  'Cleaning', 1, bp.cleaning_fee_cents, NULL, NULL, i.boat_rank * 10 + 2
FROM rb_included i JOIN booking_pricing bp ON bp.booking_id = i.booking_id WHERE bp.cleaning_fee_cents > 0
UNION ALL
SELECT md5('line:' || i.booking_id || ':addon:' || a.n)::uuid, i.trip_id, i.booking_id, i.booking_id, 'ADD_ON',
  coalesce(nullif(btrim(a.e->>'name'), ''), 'Add-on'),
  greatest(1, coalesce(round((a.e->>'quantity')::numeric)::integer, 1)),
  CASE WHEN a.e->'isComplimentary' = 'true'::jsonb THEN 0 ELSE round(coalesce((a.e->>'unitPrice')::numeric, 0) * 100)::bigint END,
  (SELECT ao.id FROM add_on ao WHERE ao.id::text = a.e->>'catalogAddOnId'), NULL, i.boat_rank * 10 + 3
FROM rb_included i
JOIN booking b ON b.id = i.booking_id
JOIN booking_pricing bp ON bp.booking_id = i.booking_id
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN json_typeof(b.add_ons) = 'array' THEN b.add_ons::jsonb ELSE '[]'::jsonb END)
  WITH ORDINALITY AS a(e, n);
--> statement-breakpoint
-- What the parts don't explain, so every member is exact: residual = (total − fee) − Σ its lines.
INSERT INTO rb_line (id, trip_id, booking_id, trip_boat_id, kind, label, quantity, unit_cents, add_on_id, rate_id, sort_order)
SELECT CASE WHEN x.residual > 0 THEN md5('line:' || x.booking_id || ':adjust') ELSE md5('line:discount:' || x.booking_id) END::uuid,
  x.trip_id, x.booking_id,
  CASE WHEN x.residual > 0 THEN x.booking_id END,
  CASE WHEN x.residual > 0 THEN 'OTHER' ELSE 'DISCOUNT' END,
  CASE WHEN x.residual > 0 THEN 'Price adjustment (before the rebuild)'
       ELSE 'Price adjustment (before the rebuild): ' || x.boat_name END,
  1, x.residual, NULL, NULL,
  CASE WHEN x.residual > 0 THEN x.boat_rank * 10 + 4 ELSE 90 END
FROM (
  SELECT i.booking_id, i.trip_id, i.boat_name, i.boat_rank,
    bp.total_amount_cents - coalesce(bp.service_fee_cents, 0)
      - coalesce((SELECT sum(l.quantity * l.unit_cents) FROM rb_line l WHERE l.booking_id = i.booking_id), 0) AS residual
  FROM rb_included i JOIN booking_pricing bp ON bp.booking_id = i.booking_id) x
WHERE x.residual <> 0;
--> statement-breakpoint
-- The service fee, one line per trip. A waived member counts total − fee.
INSERT INTO rb_line (id, trip_id, booking_id, trip_boat_id, kind, label, quantity, unit_cents, add_on_id, rate_id, sort_order)
SELECT md5('line:fee:' || i.trip_id)::uuid, i.trip_id, NULL, NULL, 'SERVICE_FEE', 'Service fee', 1,
  sum(bp.service_fee_cents), NULL, NULL, 99
FROM rb_included i JOIN booking_pricing bp ON bp.booking_id = i.booking_id
WHERE NOT bp.service_fee_waived
GROUP BY i.trip_id
HAVING sum(bp.service_fee_cents) > 0;
--> statement-breakpoint
-- No pricing row, but the old sheet had a GMV: one charter line.
INSERT INTO rb_line (id, trip_id, booking_id, trip_boat_id, kind, label, quantity, unit_cents, add_on_id, rate_id, sort_order)
SELECT md5('line:' || i.booking_id || ':charter')::uuid, i.trip_id, i.booking_id, i.booking_id, 'CHARTER',
  'Charter: ' || i.boat_name, 1, o.gmv_cents, NULL, i.rate_id, i.boat_rank * 10
FROM rb_included i JOIN booking_ops o ON o.booking_id = i.booking_id
WHERE o.gmv_cents > 0 AND NOT EXISTS (SELECT 1 FROM booking_pricing bp WHERE bp.booking_id = i.booking_id);
--> statement-breakpoint
-- Money kept from a boat dropped from a trip that's still on, so the trip's total still matches its money.
INSERT INTO rb_line (id, trip_id, booking_id, trip_boat_id, kind, label, quantity, unit_cents, add_on_id, rate_id, sort_order)
SELECT md5('line:kept:' || mb.booking_id)::uuid, mb.trip_id, mb.booking_id, mb.booking_id, 'OTHER',
  'Kept from ' || bt.name || ' (removed from the trip)', 1, mb.kept_cents, NULL, NULL, mb.boat_rank * 10 + 5
FROM rb_member mb JOIN rb_trip t ON t.trip_id = mb.trip_id
JOIN booking b ON b.id = mb.booking_id JOIN boat bt ON bt.id = b.boat_id
WHERE NOT mb.active AND t.any_active AND mb.kept_cents > 0;
--> statement-breakpoint
INSERT INTO trip_line (id, trip_id, trip_boat_id, kind, label, quantity, unit_cents, amount_cents, add_on_id, rate_id,
  sort_order, created_at, updated_at)
SELECT id, trip_id, trip_boat_id, kind, label, quantity, unit_cents, quantity * unit_cents, add_on_id, rate_id,
  sort_order, now(), now()
FROM rb_line
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'gmv_only', 'booking', i.booking_id::text, jsonb_build_object('trip_id', i.trip_id, 'gmv_cents', o.gmv_cents)
FROM rb_included i JOIN booking_ops o ON o.booking_id = i.booking_id
WHERE o.gmv_cents > 0 AND NOT EXISTS (SELECT 1 FROM booking_pricing bp WHERE bp.booking_id = i.booking_id)
UNION ALL
SELECT 'gmv_override_ignored', 'booking', bp.booking_id::text,
  jsonb_build_object('trip_id', m.trip_id, 'gmv_cents', o.gmv_cents, 'total_amount_cents', bp.total_amount_cents)
FROM booking_pricing bp JOIN booking_ops o ON o.booking_id = bp.booking_id
JOIN rebuild_booking_map m ON m.booking_id = bp.booking_id AND m.class = 'TRIP'
WHERE o.gmv_cents IS NOT NULL AND o.gmv_cents <> bp.total_amount_cents
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- KOS's other costs. OWNER_PAYOUT and CAPTAIN lines went to the trip boat (R7).
INSERT INTO trip_cost (id, trip_id, trip_boat_id, kind, label, amount_cents, created_at, updated_at)
SELECT e.id, m.trip_id, e.booking_id, e.category::text, e.label, e.amount_cents, e.created_at, e.updated_at
FROM booking_expense_line e JOIN rebuild_booking_map m ON m.booking_id = e.booking_id AND m.class = 'TRIP'
WHERE e.category IN ('FUEL', 'DOCKAGE', 'CREW', 'OTHER')
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R9 Money (§8.9)
-- =======================================================================================

-- Charges, grouped so party splits join back into one payment. Intent-only rows join
-- their session; a row with neither stays on its own.
CREATE TEMP TABLE rp ON COMMIT DROP AS
SELECT lp.*, map.trip_id,
  coalesce(lp.stripe_checkout_session_id,
           CASE WHEN lp.stripe_payment_intent_id IS NOT NULL
                THEN min(lp.stripe_checkout_session_id) OVER (PARTITION BY lp.stripe_payment_intent_id) END,
           lp.stripe_payment_intent_id, lp.id::text) AS group_key,
  link.only AS link_only,
  CASE WHEN link.only THEN 'CANCELLED'
       WHEN lp.status IN ('SUCCEEDED', 'REFUNDED', 'CHARGEBACK') THEN 'SUCCEEDED'
       ELSE lp.status::text END AS state
FROM legacy_payment lp JOIN rebuild_booking_map map ON map.booking_id = lp.payable_id
-- A Payment Link row with no session was never paid: its link is deactivated at cutover.
CROSS JOIN LATERAL (SELECT lp.stripe_payment_link_id IS NOT NULL AND lp.stripe_checkout_session_id IS NULL
  AND lp.stripe_payment_intent_id IS NULL AS only) link
WHERE lp.payable_type = 'BOOKING' AND lp.payment_type <> 'REFUND';
--> statement-breakpoint
CREATE TEMP TABLE rb_pay ON COMMIT DROP AS
SELECT group_key,
  (array_agg(id ORDER BY created_at, id))[1] AS id,
  (array_agg(trip_id ORDER BY created_at, id))[1] AS trip_id,
  count(DISTINCT trip_id) AS trips,
  count(*) AS legacy_rows, count(DISTINCT payable_id) AS bookings,
  count(DISTINCT stripe_checkout_session_id) AS sessions,
  count(DISTINCT stripe_payment_intent_id) AS intents,
  count(DISTINCT state) AS states,
  min(state) AS state,
  sum(amount_cents) AS amount_cents,
  bool_or(payment_method_type <> 'MANUAL') AS via_stripe,
  (array_agg(payment_method_detail ORDER BY created_at, id) FILTER (WHERE payment_method_type = 'MANUAL'))[1] AS manual_detail,
  (array_agg(payment_type ORDER BY created_at, id))[1] AS payment_type,
  (array_agg(stripe_checkout_session_id ORDER BY created_at, id) FILTER (WHERE stripe_checkout_session_id IS NOT NULL))[1] AS session_id,
  (array_agg(stripe_payment_intent_id ORDER BY created_at, id) FILTER (WHERE stripe_payment_intent_id IS NOT NULL))[1] AS intent_id,
  (array_agg(stripe_customer_id ORDER BY created_at, id) FILTER (WHERE stripe_customer_id IS NOT NULL))[1] AS customer_id,
  string_agg(DISTINCT nullif(btrim(notes), ''), E'\n') AS note,
  min(coalesce(processed_at, created_at)) AS received_at,
  min(created_at) AS created_at,
  greatest(max(processed_at), max(created_at)) AS updated_at,
  bool_or(link_only) AS link_only
FROM rp GROUP BY group_key;
--> statement-breakpoint
DO $r9$
BEGIN
  PERFORM pg_temp.rb_check('R9 payment rows on a booking that is not a trip', ARRAY(
    SELECT lp.id::text FROM legacy_payment lp JOIN rebuild_booking_map m ON m.booking_id = lp.payable_id
    WHERE m.class = 'INQUIRY' ORDER BY 1));
  PERFORM pg_temp.rb_check('R9 payment group spans two trips, sessions, intents or states', ARRAY(
    SELECT group_key FROM rb_pay WHERE trips > 1 OR sessions > 1 OR intents > 1 OR states > 1 ORDER BY 1));
  -- A party split has one row per boat. Two rows for one booking under one session or intent
  -- are one charge recorded twice (the old webhook and success page racing): summing them
  -- would be more than Stripe took. Fix by hand, as with 0056.
  PERFORM pg_temp.rb_check('R9 Stripe charge recorded twice on one booking', ARRAY(
    SELECT group_key FROM rb_pay WHERE legacy_rows > bookings ORDER BY 1));
END
$r9$;
--> statement-breakpoint
INSERT INTO payment (id, trip_id, amount_cents, state, method, checkout_option, stripe_checkout_session_id, checkout_expires_at,
  stripe_payment_intent_id, stripe_customer_id, reference, note, received_at, created_at, updated_at)
SELECT g.id, g.trip_id, g.amount_cents, g.state,
  CASE
    WHEN g.state = 'SUCCEEDED' AND NOT g.via_stripe THEN CASE
      WHEN lower(btrim(g.manual_detail)) = 'zelle' THEN 'ZELLE'
      WHEN lower(btrim(g.manual_detail)) = 'wire transfer' THEN 'WIRE'
      WHEN lower(btrim(g.manual_detail)) = 'cash' THEN 'CASH'
      WHEN lower(btrim(g.manual_detail)) = 'check' THEN 'CHECK'
      WHEN g.manual_detail ~* 'boatsetter|getmyboat' THEN 'MARKETPLACE'
      ELSE 'OTHER' END
    WHEN g.state = 'SUCCEEDED' THEN 'CARD'          -- corrected from Stripe by after-rebuild.ts
    WHEN g.state = 'PROCESSING' AND g.via_stripe THEN 'BANK_DEBIT'
  END,
  CASE WHEN g.via_stripe THEN CASE g.payment_type::text
    WHEN 'DEPOSIT' THEN 'DEPOSIT' WHEN 'FULL_PAYMENT' THEN 'FULL' WHEN 'PARTIAL' THEN 'BALANCE' WHEN 'ADDITIONAL' THEN 'BALANCE' END END,
  g.session_id,
  CASE WHEN g.state = 'PENDING' THEN g.created_at + interval '24 hours' END,   -- Stripe's old default; the sweeper resolves them
  g.intent_id, g.customer_id,
  CASE WHEN NOT g.via_stripe THEN nullif(btrim(g.manual_detail), '') END,
  g.note,
  CASE WHEN g.state = 'SUCCEEDED' THEN g.received_at END,
  g.created_at, g.updated_at
FROM rb_pay g
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_payment_map (legacy_id, kind, payment_id)
SELECT rp.id, 'CHARGE', g.id FROM rp JOIN rb_pay g ON g.group_key = rp.group_key
ON CONFLICT (legacy_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'payment_link_row', 'legacy_payment', rp.id::text,
  jsonb_build_object('payment_id', g.id, 'stripe_payment_link_id', rp.stripe_payment_link_id, 'status', rp.status)
FROM rp JOIN rb_pay g ON g.group_key = rp.group_key WHERE rp.link_only
UNION ALL
SELECT 'open_checkout_migrated', 'payment', g.id::text,
  jsonb_build_object('trip_id', g.trip_id, 'stripe_checkout_session_id', g.session_id, 'created_at', g.created_at)
FROM rb_pay g WHERE g.state = 'PENDING' AND g.created_at > now() - interval '24 hours'
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Refunds, grouped by the Stripe refund (one refund on a party payment was split across rows).
CREATE TEMP TABLE rr ON COMMIT DROP AS
SELECT lp.*, map.trip_id, coalesce(lp.stripe_refund_id, lp.id::text) AS group_key,
  CASE lp.status::text WHEN 'SUCCEEDED' THEN 'SUCCEEDED' WHEN 'PENDING' THEN 'PENDING' WHEN 'PROCESSING' THEN 'PENDING'
    WHEN 'FAILED' THEN 'FAILED' WHEN 'CANCELLED' THEN 'CANCELLED' END AS state,
  coalesce(
    (SELECT pm.payment_id FROM rebuild_payment_map pm WHERE pm.legacy_id = lp.refunded_payment_id AND pm.kind = 'CHARGE'),
    (SELECT p.id FROM payment p WHERE p.stripe_payment_intent_id = lp.stripe_payment_intent_id)) AS payment_id,
  (SELECT CASE WHEN count(*) = 1 THEN (array_agg(p.id))[1] END FROM payment p
   WHERE p.trip_id = map.trip_id AND p.state = 'SUCCEEDED') AS only_payment_id
FROM legacy_payment lp LEFT JOIN rebuild_booking_map map ON map.booking_id = lp.payable_id
WHERE lp.payable_type = 'BOOKING' AND lp.payment_type = 'REFUND';
--> statement-breakpoint
CREATE TEMP TABLE rb_refund ON COMMIT DROP AS
SELECT group_key, md5('refund:' || group_key)::uuid AS id,
  count(DISTINCT coalesce(payment_id, only_payment_id)) AS payments,
  bool_or(payment_id IS NULL) AS inferred,
  (array_agg(coalesce(payment_id, only_payment_id)) FILTER (WHERE coalesce(payment_id, only_payment_id) IS NOT NULL))[1] AS payment_id,
  bool_or(coalesce(payment_id, only_payment_id) IS NULL) AS unresolved,
  count(DISTINCT state) AS states, bool_or(state IS NULL) AS bad_state, min(state) AS state,
  sum(amount_cents) AS amount_cents,
  string_agg(DISTINCT nullif(btrim(notes), ''), E'\n') AS note,
  min(stripe_refund_id) AS stripe_refund_id,
  min(coalesce(processed_at, created_at)) AS refunded_at,
  min(created_at) AS created_at,
  greatest(max(processed_at), max(created_at)) AS updated_at
FROM rr GROUP BY group_key;
--> statement-breakpoint
DO $r9_refunds$
BEGIN
  PERFORM pg_temp.rb_check('R9 refund rows with a charge status', ARRAY(
    SELECT group_key FROM rb_refund WHERE bad_state OR states > 1 ORDER BY 1));
  PERFORM pg_temp.rb_check('R9 refund that resolves to no payment, or to two', ARRAY(
    SELECT group_key FROM rb_refund WHERE unresolved OR payments <> 1 ORDER BY 1));
END
$r9_refunds$;
--> statement-breakpoint
INSERT INTO refund (id, payment_id, kind, amount_cents, status, reason, note, needs_review, stripe_refund_id,
  decided_by_user_id, refunded_at, created_at, updated_at)
SELECT id, payment_id, 'REFUND', amount_cents, state, 'OTHER', coalesce(note, 'Refund before the rebuild'), false,
  stripe_refund_id, NULL, CASE WHEN state = 'SUCCEEDED' THEN refunded_at END, created_at, updated_at
FROM rb_refund
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_payment_map (legacy_id, kind, refund_id)
SELECT rr.id, 'REFUND', md5('refund:' || rr.group_key)::uuid FROM rr
ON CONFLICT (legacy_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'refund_payment_inferred', 'refund', id::text, jsonb_build_object('payment_id', payment_id, 'amount_cents', amount_cents)
FROM rb_refund WHERE inferred
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- A charge marked REFUNDED with fewer refund rows than its amount: a refund for the rest.
WITH synthesized AS (
  INSERT INTO refund (id, payment_id, kind, amount_cents, status, reason, note, refunded_at, created_at, updated_at)
  SELECT md5('refund:legacy:' || c.id)::uuid, pm.payment_id, 'REFUND', c.amount_cents - coalesce(r.cents, 0), 'SUCCEEDED', 'OTHER',
    'Refunded before refunds were tracked', coalesce(c.processed_at, c.created_at), c.created_at, now()
  FROM legacy_payment c
  JOIN rebuild_payment_map pm ON pm.legacy_id = c.id AND pm.kind = 'CHARGE'
  CROSS JOIN LATERAL (
    SELECT sum(x.amount_cents) AS cents FROM legacy_payment x
    WHERE x.payment_type = 'REFUND' AND x.refunded_payment_id = c.id AND x.status IN ('PENDING', 'PROCESSING', 'SUCCEEDED')) r
  WHERE c.payment_type <> 'REFUND' AND c.status = 'REFUNDED' AND c.amount_cents - coalesce(r.cents, 0) > 0
  ON CONFLICT (id) DO NOTHING
  RETURNING id, payment_id, amount_cents)
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'refund_synthesized', 'refund', id::text, jsonb_build_object('payment_id', payment_id, 'amount_cents', amount_cents)
FROM synthesized
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Disputes from the old timeline's events.
CREATE TEMP TABLE rb_dispute ON COMMIT DROP AS
WITH ev AS (
  SELECT e.metadata->>'disputeId' AS dispute_id, e.event_type, e.metadata, e.created_at, e.id, m.trip_id
  FROM booking_event e JOIN rebuild_booking_map m ON m.booking_id = e.booking_id
  WHERE e.event_type IN ('booking.dispute_opened', 'booking.dispute_closed')
    AND nullif(e.metadata->>'disputeId', '') IS NOT NULL),
d AS (
  SELECT dispute_id,
    count(DISTINCT trip_id) AS trips, bool_or(trip_id IS NULL) AS no_trip,
    (array_agg(trip_id) FILTER (WHERE trip_id IS NOT NULL))[1] AS trip_id,
    coalesce(min(created_at) FILTER (WHERE event_type = 'booking.dispute_opened'), min(created_at)) AS opened_at,
    (array_agg(metadata->>'status' ORDER BY created_at DESC, id DESC) FILTER (WHERE event_type = 'booking.dispute_closed'))[1] AS closed_status,
    max(created_at) FILTER (WHERE event_type = 'booking.dispute_closed') AS closed_event_at,
    max(created_at) AS last_event_at,
    (array_agg(metadata->>'amountCents' ORDER BY created_at DESC, id DESC) FILTER (WHERE metadata->>'amountCents' IS NOT NULL))[1] AS amount_text,
    (array_agg(metadata->>'reason' ORDER BY created_at DESC, id DESC) FILTER (WHERE metadata->>'reason' IS NOT NULL))[1] AS reason,
    (array_agg(metadata->>'evidenceDueBy' ORDER BY created_at DESC, id DESC) FILTER (WHERE nullif(metadata->>'evidenceDueBy', '') IS NOT NULL))[1] AS evidence_due_text
  FROM ev GROUP BY dispute_id)
SELECT d.*, p.payment_id, p.payment_amount, p.charged_back, p.guessed
FROM d
LEFT JOIN LATERAL (
  -- The trip's Stripe payment with a CHARGEBACK row, else its only one, else the largest.
  SELECT s.id AS payment_id, s.amount_cents AS payment_amount, s.charged_back,
    NOT s.charged_back OR count(*) FILTER (WHERE s.charged_back) OVER () > 1 AS guessed
  FROM (SELECT p.id, p.amount_cents,
          EXISTS (SELECT 1 FROM rebuild_payment_map pm JOIN legacy_payment lp ON lp.id = pm.legacy_id
                  WHERE pm.payment_id = p.id AND lp.status = 'CHARGEBACK') AS charged_back
        FROM payment p
        WHERE p.trip_id = d.trip_id AND p.state = 'SUCCEEDED'
          AND (p.stripe_checkout_session_id IS NOT NULL OR p.stripe_payment_intent_id IS NOT NULL)) s
  ORDER BY s.charged_back DESC, s.amount_cents DESC, s.id
  LIMIT 1) p ON true;
--> statement-breakpoint
DO $r9_disputes$
BEGIN
  PERFORM pg_temp.rb_check('R9 dispute on no trip, or on two', ARRAY(
    SELECT dispute_id FROM rb_dispute WHERE no_trip OR trips <> 1 ORDER BY 1));
  PERFORM pg_temp.rb_check('R9 dispute on a trip with no Stripe payment', ARRAY(
    SELECT dispute_id FROM rb_dispute WHERE payment_id IS NULL ORDER BY 1));
END
$r9_disputes$;
--> statement-breakpoint
INSERT INTO dispute (id, payment_id, stripe_dispute_id, amount_cents, status, reason, evidence_due_at, opened_at, closed_at,
  created_at, updated_at)
SELECT md5('dispute:' || d.dispute_id)::uuid, d.payment_id, d.dispute_id,
  coalesce(nullif(d.amount_text, '')::bigint, d.payment_amount), s.status, d.reason, d.evidence_due_text::timestamptz, d.opened_at,
  CASE WHEN s.status = 'OPEN' THEN NULL ELSE coalesce(d.closed_event_at, d.last_event_at) END,
  d.opened_at, now()
FROM rb_dispute d
CROSS JOIN LATERAL (SELECT CASE
  WHEN d.closed_status IN ('won', 'warning_closed', 'prevented') THEN 'WON'
  WHEN d.closed_status = 'lost' THEN 'LOST'
  WHEN d.charged_back THEN 'OPEN'
  ELSE 'WON' END AS status) s
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'dispute_payment_guessed', 'dispute', md5('dispute:' || dispute_id)::uuid::text,
  jsonb_build_object('stripe_dispute_id', dispute_id, 'payment_id', payment_id)
FROM rb_dispute WHERE guessed
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- A charged-back payment with no dispute on record: a placeholder that after-rebuild.ts re-syncs.
WITH legacy AS (
  INSERT INTO dispute (id, payment_id, stripe_dispute_id, amount_cents, status, opened_at, created_at, updated_at)
  SELECT md5('dispute:legacy:' || p.id)::uuid, p.id, 'legacy:' || p.id, p.amount_cents, 'OPEN', p.received_at, now(), now()
  FROM payment p
  WHERE EXISTS (SELECT 1 FROM rebuild_payment_map pm JOIN legacy_payment lp ON lp.id = pm.legacy_id
                WHERE pm.payment_id = p.id AND lp.status = 'CHARGEBACK')
    AND NOT EXISTS (SELECT 1 FROM dispute x WHERE x.payment_id = p.id)
  ON CONFLICT (id) DO NOTHING
  RETURNING id, payment_id, amount_cents)
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'dispute_legacy_id', 'dispute', id::text, jsonb_build_object('payment_id', payment_id, 'amount_cents', amount_cents)
FROM legacy
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Refund credits (rule 9.1, every trip, partial credits): a refund first absorbs any
-- overpayment, and only the rest lowers the price.
WITH g AS (SELECT trip_id, sum(amount_cents) AS gross FROM trip_line WHERE kind <> 'REFUND_CREDIT' GROUP BY trip_id),
     rcv AS (SELECT trip_id, sum(amount_cents) AS received FROM payment WHERE state = 'SUCCEEDED' GROUP BY trip_id),
     r AS (SELECT f.id, p.trip_id, f.amount_cents,
                  sum(f.amount_cents) OVER (PARTITION BY p.trip_id ORDER BY coalesce(f.refunded_at, f.created_at), f.id) AS cum,
                  greatest(0, coalesce(rcv.received, 0) - coalesce(g.gross, 0)) AS overpaid
           FROM refund f JOIN payment p ON p.id = f.payment_id
           LEFT JOIN rcv ON rcv.trip_id = p.trip_id LEFT JOIN g ON g.trip_id = p.trip_id
           WHERE f.kind = 'REFUND' AND f.status IN ('PENDING', 'SUCCEEDED'))
INSERT INTO trip_line (id, trip_id, kind, label, quantity, unit_cents, amount_cents, refund_id, sort_order, created_at, updated_at)
SELECT md5('line:credit:' || id)::uuid, trip_id, 'REFUND_CREDIT', 'Refund credit', 1, -credit, -credit, id, 100, now(), now()
FROM (SELECT *, greatest(0, cum - overpaid) - greatest(0, cum - amount_cents - overpaid) AS credit FROM r) c
WHERE credit > 0
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
-- Paid before the app tracked payments (Aidan, 2026-10-21): completed trips that ended
-- before 0083's cutoff. Disputes are ignored on purpose, so a lost one stays a balance.
-- A bank debit still clearing is money on its way, so the fill leaves it out. An open
-- checkout is not: at cutover every session is expired first (§13), so one left over was
-- abandoned. Both are logged, for staff to check once they resolve.
WITH f AS (
  SELECT t.id AS trip_id, t.completed_at, o.processing_cents, o.pending_cents,
    coalesce((SELECT sum(l.amount_cents) FROM trip_line l WHERE l.trip_id = t.id), 0)
      - coalesce((SELECT sum(p.amount_cents) FROM payment p WHERE p.trip_id = t.id AND p.state = 'SUCCEEDED'), 0)
      + coalesce((SELECT sum(r.amount_cents) FROM refund r JOIN payment p ON p.id = r.payment_id
                  WHERE p.trip_id = t.id AND r.status = 'SUCCEEDED'), 0)
      - o.processing_cents AS fill
  FROM trip t
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(p.amount_cents) FILTER (WHERE p.state = 'PROCESSING'), 0) AS processing_cents,
           coalesce(sum(p.amount_cents) FILTER (WHERE p.state = 'PENDING'), 0) AS pending_cents
    FROM payment p WHERE p.trip_id = t.id) o
  WHERE t.stage = 'COMPLETED' AND t.completed_at < '2026-10-22T04:00:00Z'),
added AS (
  INSERT INTO payment (id, trip_id, amount_cents, state, method, reference, received_at, created_at, updated_at)
  SELECT md5('payment:outside:' || trip_id)::uuid, trip_id, fill, 'SUCCEEDED', 'OTHER', 'Paid before the app tracked payments',
    completed_at, now(), now()
  FROM f WHERE fill > 0
  ON CONFLICT (id) DO NOTHING
  RETURNING id, trip_id, amount_cents)
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'history_payment_added', 'trip', trip_id::text, jsonb_build_object('payment_id', id, 'amount_cents', amount_cents)
FROM added
UNION ALL
SELECT 'history_fill_open_payment', 'trip', trip_id::text,
  jsonb_build_object('fill_cents', greatest(fill, 0), 'processing_cents', processing_cents, 'pending_cents', pending_cents)
FROM f WHERE processing_cents > 0 OR pending_cents > 0
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Rule 3 by what was kept: a sold, future trip whose money all went back is reserved by
-- pay later too, so none sits RESERVED with nothing paid (V16).
WITH marked AS (
  UPDATE trip t SET pay_later_reason = 'Marked booked before the rebuild; what was paid was refunded or charged back',
    pay_later_set_at = lb.updated_at
  FROM rb_trip r JOIN booking lb ON lb.id = r.lead_id
  WHERE r.trip_id = t.id AND r.rule = 3 AND r.received_cents > 0 AND t.pay_later_reason IS NULL
    AND pg_temp.rb_paid(t.id) <= 0
  RETURNING t.id, r.received_cents, pg_temp.rb_paid(t.id) AS paid_cents)
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'pay_later_migrated', 'trip', id::text,
  jsonb_build_object('stage', 'RESERVED', 'received_cents', received_cents, 'paid_cents', paid_cents)
FROM marked
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'lost_dispute_balance', 'trip', p.trip_id::text, jsonb_build_object('dispute_id', d.id, 'amount_cents', d.amount_cents)
FROM dispute d JOIN payment p ON p.id = d.payment_id JOIN trip t ON t.id = p.trip_id
WHERE d.status = 'LOST' AND t.stage = 'COMPLETED'
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- The old sheet's paid figures are copies of the rows. A disagreement is only noted.
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'ops_paid_mismatch', 'booking', o.booking_id::text, jsonb_build_object('paid_cents', o.paid_cents,
    'client_paid', o.client_paid, 'kept_cents', m.kept_cents, 'total_cents', x.total_cents)
FROM booking_ops o
JOIN rebuild_booking_map m ON m.booking_id = o.booking_id
LEFT JOIN booking_pricing bp ON bp.booking_id = o.booking_id
CROSS JOIN LATERAL (SELECT bp.total_amount_cents
  - CASE WHEN bp.service_fee_waived THEN coalesce(bp.service_fee_cents, 0) ELSE 0 END AS total_cents) x
WHERE (o.paid_cents IS NOT NULL AND o.paid_cents <> m.kept_cents)
   OR (o.client_paid IS TRUE AND m.kept_cents < coalesce(x.total_cents, 1))
   OR (o.client_paid IS FALSE AND m.kept_cents > 0 AND m.kept_cents >= x.total_cents)
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R10 Payouts and commissions (§8.10)
-- =======================================================================================

DO $r10$
BEGIN
  PERFORM pg_temp.rb_check('R10 owner payout on a booking that is not a trip boat', ARRAY(
    SELECT o.id::text FROM legacy_owner_payout o
    WHERE NOT EXISTS (SELECT 1 FROM trip_boat tb WHERE tb.id = o.booking_id) ORDER BY 1));
END
$r10$;
--> statement-breakpoint
-- Same ids. 0083's OUTSIDE_APP history rows carry over as they are.
INSERT INTO owner_payout (id, owner_account_id, trip_boat_id, payment_id, amount_cents, method, status, stripe_transfer_id,
  stripe_payout_id, reversed_cents, failure_reason, reference, paid_at, created_by_user_id, created_at, updated_at)
SELECT o.id, o.owner_account_id, o.booking_id, pm.payment_id, o.amount_cents, o.method::text, o.status::text,
  o.stripe_transfer_id, o.stripe_payout_id, o.reversed_cents, o.failure_reason, o.reference,
  CASE WHEN o.status = 'PAID' THEN coalesce(o.paid_at, o.updated_at) ELSE o.paid_at END,
  o.created_by_user_id, o.created_at, o.updated_at
FROM legacy_owner_payout o
LEFT JOIN rebuild_payment_map pm ON pm.legacy_id = o.payment_id AND pm.kind = 'CHARGE'
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'payout_paid_at_filled', 'owner_payout', o.id::text, jsonb_build_object('paid_at', o.updated_at)
FROM legacy_owner_payout o WHERE o.status = 'PAID' AND o.paid_at IS NULL
UNION ALL
-- sent_to_owner_cents was a copy of the PAID rows; it's never turned into payouts.
SELECT 'ops_sent_to_owner_mismatch', 'booking', ops.booking_id::text,
  jsonb_build_object('sent_to_owner_cents', ops.sent_to_owner_cents, 'paid_payouts_cents', coalesce(p.cents, 0))
FROM booking_ops ops
LEFT JOIN LATERAL (SELECT sum(o.amount_cents - o.reversed_cents) AS cents FROM legacy_owner_payout o
                   WHERE o.booking_id = ops.booking_id AND o.status = 'PAID') p ON true
WHERE ops.sent_to_owner_cents IS NOT NULL AND ops.sent_to_owner_cents <> coalesce(p.cents, 0)
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- Commissions: one per (trip, agent broker) from the members' old sheet rows.
CREATE TEMP TABLE rb_agent ON COMMIT DROP AS
SELECT mb.trip_id, md5('broker:agent:' || lower(btrim(o.agent_code)))::uuid AS broker_id,
  sum(coalesce(o.commission_agent_cents, o.commission_cents, 0)) AS amount_cents,
  sum(o.commission_kos_cents) AS kos_cents,
  min(o.created_at) AS created_at
FROM rb_member mb JOIN booking_ops o ON o.booking_id = mb.booking_id
WHERE nullif(btrim(o.agent_code), '') IS NOT NULL
GROUP BY 1, 2;
--> statement-breakpoint
INSERT INTO commission (id, trip_id, broker_id, role, rate_bps, amount_cents, status, paid_at, reference, note, created_at, updated_at)
SELECT md5('commission:' || a.trip_id || ':' || a.broker_id)::uuid, a.trip_id, a.broker_id, 'BROUGHT', NULL, a.amount_cents,
  CASE WHEN t.stage = 'COMPLETED' THEN 'PAID' WHEN t.stage IN ('LOST', 'CANCELLED') THEN 'CANCELLED' ELSE 'OWED' END,
  CASE WHEN t.stage = 'COMPLETED' THEN t.completed_at END,
  CASE WHEN t.stage = 'COMPLETED' THEN 'Paid outside the app (old spreadsheet)' END,
  'From the old spreadsheet' || coalesce('; KOS share ' || a.kos_cents, ''),
  a.created_at, now()
FROM rb_agent a JOIN trip t ON t.id = a.trip_id
WHERE a.amount_cents > 0
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
-- Who brought the trip: its agent, the first by amount when there are several.
UPDATE trip t SET brought_by_broker_id = a.broker_id
FROM (SELECT DISTINCT ON (trip_id) trip_id, broker_id FROM rb_agent ORDER BY trip_id, amount_cents DESC, broker_id) a
WHERE a.trip_id = t.id AND t.brought_by_broker_id IS DISTINCT FROM a.broker_id;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'multiple_agents', 'trip', trip_id::text, jsonb_agg(jsonb_build_object('broker_id', broker_id, 'amount_cents', amount_cents))
FROM rb_agent GROUP BY trip_id HAVING count(*) > 1
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R11 History (§8.11)
-- =======================================================================================

INSERT INTO event (id, trip_id, trip_boat_id, inquiry_id, type, actor_kind, actor_user_id, channel, summary, content,
  contact_method, before, after, data, created_at)
SELECT e.id, m.trip_id, CASE WHEN m.class = 'TRIP' THEN e.booking_id END, m.inquiry_id, e.event_type,
  CASE WHEN e.actor_type = 'admin' THEN 'STAFF' WHEN e.actor_type = 'user' THEN 'GUEST'
       WHEN e.channel = 'stripe' THEN 'STRIPE' ELSE 'SYSTEM' END,
  e.actor_id, e.channel, coalesce(nullif(btrim(e.display_message), ''), e.event_type), e.content, e.contact_method,
  e.previous_state, e.new_state,
  CASE WHEN jsonb_typeof(e.metadata) = 'object' THEN e.metadata
       WHEN e.metadata IS NULL THEN '{}'::jsonb
       ELSE jsonb_build_object('metadata', e.metadata) END
    || jsonb_build_object('legacyBookingId', e.booking_id),
  e.created_at
FROM booking_event e JOIN rebuild_booking_map m ON m.booking_id = e.booking_id
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO event (id, trip_id, trip_boat_id, inquiry_id, type, actor_kind, actor_user_id, summary, data, created_at)
SELECT h.id, m.trip_id, CASE WHEN m.class = 'TRIP' THEN h.booking_id END, m.inquiry_id, 'legacy.status_changed',
  CASE WHEN h.changed_by_user_id IS NOT NULL THEN 'STAFF' ELSE 'SYSTEM' END, h.changed_by_user_id,
  CASE WHEN h.from_status IS NULL THEN 'Status ' || h.to_status || ' (before the rebuild)'
       ELSE 'Status ' || h.from_status || ' → ' || h.to_status || ' (before the rebuild)' END,
  jsonb_build_object('from', h.from_status, 'to', h.to_status, 'reason', h.reason, 'metadata', h.metadata),
  h.created_at
FROM booking_status_history h JOIN rebuild_booking_map m ON m.booking_id = h.booking_id
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
-- One per trip: what the old rows said that the new model doesn't keep.
INSERT INTO event (id, trip_id, type, actor_kind, summary, data, created_at)
SELECT md5('event:migrated:' || t.trip_id)::uuid, t.trip_id, 'trip.migrated', 'SYSTEM', 'Moved to the new trip model',
  jsonb_build_object('groupName', g.name, 'members', (
    SELECT jsonb_agg(jsonb_build_object(
        'bookingId', b.id, 'status', b.booking_status, 'type', b.booking_type, 'source', b.source,
        'customerMessage', b.customer_message, 'budgetCents', b.budget_cents, 'destination', b.destination,
        'preferredTimeOfDay', b.preferred_time_of_day,
        'dropoffLocation', b.dropoff_location, 'estimatedValueCents', b.estimated_value_cents,
        'depositAmountCents', bp.deposit_amount_cents,
        'ops', CASE WHEN o.booking_id IS NOT NULL THEN jsonb_build_object(
          'paidCents', o.paid_cents, 'clientPaid', o.client_paid, 'expenseCents', o.expense_cents,
          'sentToOwnerCents', o.sent_to_owner_cents, 'gmvCents', o.gmv_cents, 'sourceOverride', o.source_override,
          'commissionKosCents', o.commission_kos_cents) END)
      ORDER BY mb.boat_rank)
    FROM rb_member mb JOIN booking b ON b.id = mb.booking_id
    LEFT JOIN booking_pricing bp ON bp.booking_id = b.id LEFT JOIN booking_ops o ON o.booking_id = b.id
    WHERE mb.trip_id = t.trip_id)),
  now()
FROM rb_trip t LEFT JOIN booking_group g ON g.id = t.trip_id
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO event (id, inquiry_id, type, actor_kind, summary, content, created_at)
SELECT md5('event:note:' || b.id)::uuid, m.inquiry_id, 'note.added', 'SYSTEM', 'Staff notes (before the rebuild)',
  btrim(b.admin_notes), b.updated_at
FROM booking b JOIN rebuild_booking_map m ON m.booking_id = b.id AND m.class = 'INQUIRY'
WHERE nullif(btrim(b.admin_notes), '') IS NOT NULL
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R12 Calendar (§8.12). Each later kind must fit around the earlier ones.
-- =======================================================================================

DO $r12$
BEGIN
  -- Two booked trip boats on one boat at once can't both be kept: fix by hand, as with 0056.
  PERFORM pg_temp.rb_check('R12 true overlaps between booked trips', ARRAY(
    SELECT id || ' & ' || next_id FROM (
      SELECT tb.id, tb.ends_at,
        lead(tb.id) OVER w AS next_id, lead(tb.starts_at) OVER w AS next_start
      FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id JOIN boat b ON b.id = tb.boat_id
      WHERE t.stage IN ('RESERVED', 'CONFIRMED', 'COMPLETED') AND tb.removed_at IS NULL
        AND tb.ends_at + make_interval(mins => b.turnaround_minutes) > now()
      WINDOW w AS (PARTITION BY tb.boat_id ORDER BY tb.starts_at, tb.id)) c
    WHERE next_start < ends_at ORDER BY 1));
END
$r12$;
--> statement-breakpoint
-- 1. TRIP rows. Plain inserts, so a true overlap RAISEs. A gap shorter than the
--    turnaround is fitted: the earlier row's busy_until is capped at the next start.
WITH c AS (
  SELECT tb.id, tb.boat_id, tb.starts_at, tb.ends_at, b.turnaround_minutes,
         lead(tb.starts_at) OVER (PARTITION BY tb.boat_id ORDER BY tb.starts_at, tb.id) AS next_start
  FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id JOIN boat b ON b.id = tb.boat_id
  WHERE t.stage IN ('RESERVED','CONFIRMED','COMPLETED') AND tb.removed_at IS NULL
    AND tb.ends_at + make_interval(mins => b.turnaround_minutes) > now())
INSERT INTO busy_time (id, boat_id, kind, trip_boat_id, starts_at, ends_at, busy_until, created_at, updated_at)
SELECT md5('busy:' || id)::uuid, boat_id, 'TRIP', id, starts_at, ends_at,
       CASE WHEN next_start IS NOT NULL AND next_start < ends_at + make_interval(mins => turnaround_minutes)
            THEN greatest(ends_at, next_start) ELSE ends_at + make_interval(mins => turnaround_minutes) END,
       now(), now()
FROM c
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'turnaround_shortened', 'trip_boat', bt.trip_boat_id::text, jsonb_build_object('trip_boat_id', bt.trip_boat_id,
    'wanted', bt.ends_at + make_interval(mins => b.turnaround_minutes), 'got', bt.busy_until)
FROM busy_time bt JOIN boat b ON b.id = bt.boat_id
WHERE bt.kind = 'TRIP' AND bt.busy_until < bt.ends_at + make_interval(mins => b.turnaround_minutes)
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- 2–4. Payments clearing, blocks, then quote holds, row by row: a clash is reported, never skipped silently.
DO $busy$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT * FROM (
      SELECT 1 AS kind_rank, md5('busy:' || tb.id)::uuid AS id, tb.boat_id, 'PAYMENT_CLEARING' AS kind, tb.id AS trip_boat_id,
        tb.starts_at, tb.ends_at, tb.ends_at + make_interval(mins => b.turnaround_minutes) AS busy_until,
        NULL::timestamptz AS expires_at, NULL::text AS note, NULL::uuid AS created_by_user_id, now() AS created_at,
        'clearing_hold_skipped' AS skip_kind, 'trip_boat' AS ref_table, tb.id::text AS ref_id, t.id AS trip_id
      FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id JOIN boat b ON b.id = tb.boat_id
      WHERE t.stage = 'QUOTED' AND tb.removed_at IS NULL
        AND EXISTS (SELECT 1 FROM payment p WHERE p.trip_id = t.id AND p.state = 'PROCESSING')
      UNION ALL
      SELECT 2, md5('busy:block:' || k.id)::uuid, k.boat_id,
        CASE WHEN k.blocking_type IN ('MAINTENANCE', 'OWNER_USE', 'WEATHER') THEN k.blocking_type::text ELSE 'BLOCK' END,
        NULL::uuid, k.start_time, k.end_time, k.end_time + make_interval(mins => b.turnaround_minutes), NULL::timestamptz,
        CASE WHEN k.blocking_type IN ('MAINTENANCE', 'OWNER_USE', 'WEATHER') THEN nullif(btrim(k.reason), '')
             ELSE concat_ws(': ', k.blocking_type::text, nullif(btrim(k.reason), '')) END,
        k.created_by, k.created_at, 'block_skipped', 'boat_blocking', k.id::text, NULL::uuid
      FROM boat_blocking k JOIN boat b ON b.id = k.boat_id
      WHERE k.end_time + make_interval(mins => b.turnaround_minutes) > now() AND k.end_time > k.start_time
      UNION ALL
      SELECT 3, md5('busy:' || tb.id)::uuid, tb.boat_id, 'QUOTE_HOLD', tb.id,
        tb.starts_at, tb.ends_at, tb.ends_at + make_interval(mins => b.turnaround_minutes),
        lb.published_at + make_interval(hours => s.quote_hold_hours), NULL::text, NULL::uuid, now(),
        'quote_hold_skipped', 'trip_boat', tb.id::text, t.id
      FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id JOIN boat b ON b.id = tb.boat_id
      JOIN rb_trip rt ON rt.trip_id = t.id JOIN booking lb ON lb.id = rt.lead_id
      JOIN app_setting s ON s.id = 1
      WHERE t.stage = 'QUOTED' AND NOT t.hidden_until_paid AND tb.removed_at IS NULL AND tb.starts_at > now()
        AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.trip_id = t.id AND p.state = 'PROCESSING')
        AND lb.published_at > now() - make_interval(hours => s.quote_hold_hours)
    ) c
    ORDER BY kind_rank, boat_id, starts_at
  LOOP
    BEGIN
      INSERT INTO busy_time (id, boat_id, kind, trip_boat_id, starts_at, ends_at, busy_until, expires_at, note,
        created_by_user_id, created_at, updated_at)
      VALUES (r.id, r.boat_id, r.kind, r.trip_boat_id, r.starts_at, r.ends_at, r.busy_until, r.expires_at, r.note,
        r.created_by_user_id, r.created_at, now())
      ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN exclusion_violation THEN
      INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
      VALUES (r.skip_kind, r.ref_table, r.ref_id, jsonb_build_object('boat_id', r.boat_id, 'starts_at', r.starts_at))
      ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
      -- Money in flight, but the date was taken: the trip is paid and not reserved (§8.12).
      IF r.kind_rank = 1 THEN
        INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
        VALUES ('paid_not_reserved', 'trip', r.trip_id::text, jsonb_build_object('stage', 'QUOTED', 'clearing', true))
        ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
      END IF;
    END;
  END LOOP;
END
$busy$;
--> statement-breakpoint
-- A block that ends when it starts holds nothing; busy_time_range would refuse it.
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'block_skipped', 'boat_blocking', k.id::text,
  jsonb_build_object('boat_id', k.boat_id, 'starts_at', k.start_time, 'ends_at', k.end_time, 'reason', 'empty range')
FROM boat_blocking k JOIN boat b ON b.id = k.boat_id
WHERE k.end_time + make_interval(mins => b.turnaround_minutes) > now() AND k.end_time <= k.start_time
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
-- A recurring block keeps only the occurrence it stored.
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'recurring_block', 'boat_blocking', k.id::text,
  jsonb_build_object('boat_id', k.boat_id, 'recurrence_pattern', k.recurrence_pattern, 'starts_at', k.start_time)
FROM boat_blocking k JOIN boat b ON b.id = k.boat_id
WHERE k.is_recurring AND k.end_time + make_interval(mins => b.turnaround_minutes) > now()
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint

-- =======================================================================================
-- R13 Links and leftovers (§8.13)
-- =======================================================================================

UPDATE inbound_email ie SET inquiry_id = coalesce(m.inquiry_id, m.converted_inquiry_id)
FROM rebuild_booking_map m
WHERE m.booking_id = ie.deal_id AND coalesce(m.inquiry_id, m.converted_inquiry_id) IS NOT NULL
  AND ie.inquiry_id IS DISTINCT FROM coalesce(m.inquiry_id, m.converted_inquiry_id);
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'inbound_email_unlinked', 'inbound_email', ie.id::text, jsonb_build_object('deal_id', ie.deal_id, 'subject', ie.subject)
FROM inbound_email ie WHERE ie.deal_id IS NOT NULL AND ie.inquiry_id IS NULL
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
UPDATE review rv SET trip_id = m.trip_id
FROM rebuild_booking_map m
WHERE m.booking_id = rv.booking_id AND m.trip_id IS NOT NULL AND rv.trip_id IS DISTINCT FROM m.trip_id;
--> statement-breakpoint
INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
SELECT 'review_unlinked', 'review', rv.id::text, jsonb_build_object('booking_id', rv.booking_id)
FROM review rv WHERE rv.booking_id IS NOT NULL AND rv.trip_id IS NULL
ON CONFLICT (kind, ref_table, ref_id) DO NOTHING;
--> statement-breakpoint
UPDATE marketing_campaign SET audience = CASE audience
    WHEN 'Accounts' THEN 'account' WHEN 'Bookings' THEN 'booking' ELSE 'import:' || audience END
WHERE audience NOT IN ('ALL', 'account', 'booking') AND audience NOT LIKE 'import:%';
--> statement-breakpoint

-- =======================================================================================
-- V Verification (§9). A mismatch rolls the whole rebuild back.
-- =======================================================================================

DO $verify$
BEGIN
  -- V1 Coverage
  PERFORM pg_temp.rb_check('V1 booking not mapped exactly once', ARRAY(
    SELECT b.id::text FROM booking b WHERE NOT EXISTS (SELECT 1 FROM rebuild_booking_map m WHERE m.booking_id = b.id)
    UNION ALL SELECT m.booking_id::text FROM rebuild_booking_map m WHERE NOT EXISTS (SELECT 1 FROM booking b WHERE b.id = m.booking_id)
    ORDER BY 1));
  PERFORM pg_temp.rb_check('V1 TRIP booking without its trip boat', ARRAY(
    SELECT m.booking_id::text FROM rebuild_booking_map m
    WHERE m.class = 'TRIP' AND NOT EXISTS (SELECT 1 FROM trip_boat tb WHERE tb.id = m.booking_id AND tb.trip_id = m.trip_id)
    ORDER BY 1));
  PERFORM pg_temp.rb_check('V1 INQUIRY booking without its inquiry', ARRAY(
    SELECT m.booking_id::text FROM rebuild_booking_map m
    WHERE m.class = 'INQUIRY' AND NOT EXISTS (SELECT 1 FROM inquiry i WHERE i.id = m.booking_id)
    ORDER BY 1));

  -- V2 Trips
  PERFORM pg_temp.rb_check('V2 trip count', ARRAY(
    SELECT format('%s trips, %s expected', a.n, e.n)
    FROM (SELECT count(*) AS n FROM trip) a, (SELECT count(DISTINCT trip_id) AS n FROM rebuild_booking_map WHERE class = 'TRIP') e
    WHERE a.n <> e.n));
  PERFORM pg_temp.rb_check('V2 trip with no trip boat', ARRAY(
    SELECT t.id::text FROM trip t WHERE NOT EXISTS (SELECT 1 FROM trip_boat tb WHERE tb.trip_id = t.id) ORDER BY 1));
  PERFORM pg_temp.rb_check('V2 trip hidden until paid', ARRAY(
    SELECT id::text FROM trip WHERE hidden_until_paid ORDER BY 1));

  -- V3 Price per trip
  PERFORM pg_temp.rb_check('V3 trip price differs from its old rows', ARRAY(
    WITH expected AS (
      SELECT mb.trip_id, sum(CASE
          WHEN (mb.active OR NOT t.any_active) AND bp.booking_id IS NOT NULL
            THEN bp.total_amount_cents - CASE WHEN bp.service_fee_waived THEN coalesce(bp.service_fee_cents, 0) ELSE 0 END
          WHEN (mb.active OR NOT t.any_active) AND o.gmv_cents > 0 THEN o.gmv_cents
          WHEN NOT mb.active AND t.any_active AND mb.kept_cents > 0 THEN mb.kept_cents
          ELSE 0 END) AS cents
      FROM rb_member mb JOIN rb_trip t ON t.trip_id = mb.trip_id
      LEFT JOIN booking_pricing bp ON bp.booking_id = mb.booking_id LEFT JOIN booking_ops o ON o.booking_id = mb.booking_id
      GROUP BY mb.trip_id),
    actual AS (SELECT trip_id, sum(amount_cents) AS cents FROM trip_line WHERE kind <> 'REFUND_CREDIT' GROUP BY trip_id)
    SELECT format('%s: %s, expected %s', coalesce(e.trip_id, a.trip_id), coalesce(a.cents, 0), coalesce(e.cents, 0))
    FROM expected e FULL JOIN actual a ON a.trip_id = e.trip_id
    WHERE coalesce(a.cents, 0) <> coalesce(e.cents, 0) ORDER BY 1));

  -- V4 Payments
  PERFORM pg_temp.rb_check('V4 money received differs', ARRAY(
    SELECT format('%s received, %s expected', a.cents, e.cents)
    FROM (SELECT coalesce(sum(amount_cents), 0) AS cents FROM payment
          WHERE state = 'SUCCEEDED' AND id <> md5('payment:outside:' || trip_id)::uuid) a,
         (SELECT coalesce(sum(amount_cents), 0) AS cents FROM legacy_payment
          WHERE payment_type <> 'REFUND' AND status IN ('SUCCEEDED', 'REFUNDED', 'CHARGEBACK')) e
    WHERE a.cents <> e.cents));
  PERFORM pg_temp.rb_check('V4 payments per state differ', ARRAY(
    WITH a AS (SELECT state, count(*) AS n FROM payment WHERE id <> md5('payment:outside:' || trip_id)::uuid GROUP BY state),
         e AS (SELECT state, count(DISTINCT group_key) AS n FROM rp GROUP BY state)
    SELECT format('%s: %s, expected %s', coalesce(a.state, e.state), coalesce(a.n, 0), coalesce(e.n, 0))
    FROM a FULL JOIN e ON e.state = a.state WHERE coalesce(a.n, 0) <> coalesce(e.n, 0)));
  PERFORM pg_temp.rb_check('V4 legacy payment row not mapped, or mapped to nothing', ARRAY(
    SELECT lp.id::text FROM legacy_payment lp LEFT JOIN rebuild_payment_map pm ON pm.legacy_id = lp.id
    WHERE pm.legacy_id IS NULL
       OR (pm.kind = 'CHARGE' AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.id = pm.payment_id))
       OR (pm.kind = 'REFUND' AND NOT EXISTS (SELECT 1 FROM refund f WHERE f.id = pm.refund_id))
    ORDER BY 1));

  -- V5 Refunds
  PERFORM pg_temp.rb_check('V5 refunds per status differ', ARRAY(
    WITH a AS (SELECT f.status, sum(f.amount_cents) AS cents FROM refund f
               WHERE EXISTS (SELECT 1 FROM rebuild_payment_map pm WHERE pm.refund_id = f.id) GROUP BY f.status),
         e AS (SELECT state AS status, sum(amount_cents) AS cents FROM rr GROUP BY state)
    SELECT format('%s: %s, expected %s', coalesce(a.status, e.status), coalesce(a.cents, 0), coalesce(e.cents, 0))
    FROM a FULL JOIN e ON e.status = a.status WHERE coalesce(a.cents, 0) <> coalesce(e.cents, 0)));
  PERFORM pg_temp.rb_check('V5 payment refunded beyond its amount', ARRAY(
    SELECT p.id::text FROM payment p JOIN refund f ON f.payment_id = p.id
    WHERE f.status IN ('PENDING', 'SUCCEEDED') GROUP BY p.id, p.amount_cents
    HAVING sum(f.amount_cents) > p.amount_cents ORDER BY 1));

  -- V6 Paid per trip. With no REFUNDED or CHARGEBACK rows: new paid = old unfloored net paid.
  PERFORM pg_temp.rb_check('V6 paid differs from the old rows', ARRAY(
    WITH lost AS (
      SELECT p.trip_id, sum(d.amount_cents) AS cents FROM dispute d JOIN payment p ON p.id = d.payment_id
      WHERE d.status = 'LOST' GROUP BY p.trip_id),
    actual AS (
      SELECT t.id AS trip_id,
        coalesce((SELECT sum(p.amount_cents) FROM payment p
                  WHERE p.trip_id = t.id AND p.state = 'SUCCEEDED' AND p.id <> md5('payment:outside:' || t.id)::uuid), 0)
        - coalesce((SELECT sum(f.amount_cents) FROM refund f JOIN payment p ON p.id = f.payment_id
                    WHERE p.trip_id = t.id AND f.status = 'SUCCEEDED'), 0)
        - coalesce(lost.cents, 0) AS cents
      FROM trip t LEFT JOIN lost ON lost.trip_id = t.id),
    expected AS (
      SELECT t.id AS trip_id,
        coalesce((SELECT sum(mb.kept_cents) FROM rb_member mb WHERE mb.trip_id = t.id), 0)
        + coalesce((SELECT sum(rp.amount_cents) FROM rp WHERE rp.trip_id = t.id AND rp.status = 'CHARGEBACK'), 0)
        - coalesce(lost.cents, 0)
        - coalesce((SELECT sum(f.amount_cents) FROM refund f JOIN payment p ON p.id = f.payment_id
                    WHERE p.trip_id = t.id AND NOT EXISTS (SELECT 1 FROM rebuild_payment_map pm WHERE pm.refund_id = f.id)), 0)
        + coalesce((SELECT sum(rp.amount_cents) FROM rp WHERE rp.trip_id = t.id AND rp.status = 'REFUNDED'), 0) AS cents
      FROM trip t LEFT JOIN lost ON lost.trip_id = t.id)
    SELECT format('%s: %s, expected %s', a.trip_id, a.cents, e.cents)
    FROM actual a JOIN expected e ON e.trip_id = a.trip_id WHERE a.cents <> e.cents ORDER BY 1));

  -- V7 Credits
  PERFORM pg_temp.rb_check('V7 refund credit beyond its refund, or on a refund that is not live', ARRAY(
    SELECT l.id::text FROM trip_line l JOIN refund f ON f.id = l.refund_id
    WHERE l.kind = 'REFUND_CREDIT'
      AND (-l.amount_cents > f.amount_cents OR f.kind <> 'REFUND' OR f.status NOT IN ('PENDING', 'SUCCEEDED'))
    ORDER BY 1));

  -- V8 Owner payouts
  PERFORM pg_temp.rb_check('V8 owner payouts differ', ARRAY(
    SELECT format('%s payouts of %s (%s reversed), expected %s of %s (%s reversed)', a.n, a.cents, a.reversed, e.n, e.cents, e.reversed)
    FROM (SELECT count(*) AS n, coalesce(sum(amount_cents), 0) AS cents, coalesce(sum(reversed_cents), 0) AS reversed
          FROM owner_payout) a,
         (SELECT count(*) AS n, coalesce(sum(amount_cents), 0) AS cents, coalesce(sum(reversed_cents), 0) AS reversed
          FROM legacy_owner_payout) e
    WHERE (a.n, a.cents, a.reversed) IS DISTINCT FROM (e.n, e.cents, e.reversed)));
  PERFORM pg_temp.rb_check('V8 owner payouts per status differ', ARRAY(
    WITH a AS (SELECT status, count(*) AS n FROM owner_payout GROUP BY status),
         e AS (SELECT status::text AS status, count(*) AS n FROM legacy_owner_payout GROUP BY status)
    SELECT format('%s: %s, expected %s', coalesce(a.status, e.status), coalesce(a.n, 0), coalesce(e.n, 0))
    FROM a FULL JOIN e ON e.status = a.status WHERE coalesce(a.n, 0) <> coalesce(e.n, 0)));
  PERFORM pg_temp.rb_check('V8 owner payout lost or gained its payment', ARRAY(
    SELECT o.id::text FROM owner_payout o JOIN legacy_owner_payout l ON l.id = o.id
    WHERE (o.payment_id IS NULL) <> (l.payment_id IS NULL) OR o.trip_boat_id <> l.booking_id ORDER BY 1));

  -- V9 Owner pay and costs (trip-class bookings)
  PERFORM pg_temp.rb_check('V9 owner pay, captain cost, costs or crew differ', ARRAY(
    SELECT format('%s: %s, expected %s', what, a, e) FROM (
      SELECT 'owner pay' AS what, (SELECT coalesce(sum(owner_pay_cents), 0) FROM trip_boat) AS a,
        (SELECT coalesce(sum(e.amount_cents), 0) FROM booking_expense_line e
         JOIN rebuild_booking_map m ON m.booking_id = e.booking_id AND m.class = 'TRIP' WHERE e.category = 'OWNER_PAYOUT') AS e
      UNION ALL
      SELECT 'captain cost', (SELECT coalesce(sum(captain_cost_cents), 0) FROM trip_boat),
        (SELECT coalesce(sum(e.amount_cents), 0) FROM booking_expense_line e
         JOIN rebuild_booking_map m ON m.booking_id = e.booking_id AND m.class = 'TRIP' WHERE e.category = 'CAPTAIN')
      UNION ALL
      SELECT 'costs', (SELECT coalesce(sum(amount_cents), 0) FROM trip_cost),
        (SELECT coalesce(sum(e.amount_cents), 0) FROM booking_expense_line e
         JOIN rebuild_booking_map m ON m.booking_id = e.booking_id AND m.class = 'TRIP'
         WHERE e.category IN ('FUEL', 'DOCKAGE', 'CREW', 'OTHER'))
      UNION ALL
      SELECT 'crew', (SELECT count(*) FROM trip_boat_crew),
        (SELECT count(*) FROM booking_crew c JOIN rebuild_booking_map m ON m.booking_id = c.booking_id AND m.class = 'TRIP')
    ) s WHERE a <> e));

  -- V10 Customers
  PERFORM pg_temp.rb_check('V10 trip or inquiry without a customer', ARRAY(
    SELECT 'trip ' || t.id FROM trip t WHERE NOT EXISTS (SELECT 1 FROM customer c WHERE c.id = t.customer_id)
    UNION ALL SELECT 'inquiry ' || i.id FROM inquiry i WHERE NOT EXISTS (SELECT 1 FROM customer c WHERE c.id = i.customer_id)
    ORDER BY 1));
  PERFORM pg_temp.rb_check('V10 customer email is a marketplace relay', ARRAY(
    SELECT id::text FROM customer WHERE pg_temp.rb_relay(email) ORDER BY 1));
  PERFORM pg_temp.rb_check('V10 booking email with no customer', ARRAY(
    SELECT b.id::text FROM booking b JOIN rb_customer_of_booking c ON c.booking_id = b.id
    WHERE NOT c.via_user AND pg_temp.rb_email(b.customer_email) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM customer cu WHERE cu.email = pg_temp.rb_email(b.customer_email))
    ORDER BY 1));

  -- V11 Calendar
  PERFORM pg_temp.rb_check('V11 booked trip boat without exactly one TRIP row', ARRAY(
    SELECT tb.id::text FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id
    WHERE t.stage IN ('RESERVED', 'CONFIRMED') AND tb.removed_at IS NULL AND tb.ends_at > now()
      AND (SELECT count(*) FROM busy_time bt WHERE bt.trip_boat_id = tb.id AND bt.kind = 'TRIP') <> 1
    ORDER BY 1));
  PERFORM pg_temp.rb_check('V11 busy row on a closed trip or a removed boat', ARRAY(
    SELECT bt.id::text FROM busy_time bt JOIN trip_boat tb ON tb.id = bt.trip_boat_id JOIN trip t ON t.id = tb.trip_id
    WHERE t.stage IN ('LOST', 'CANCELLED') OR tb.removed_at IS NOT NULL ORDER BY 1));
  PERFORM pg_temp.rb_check('V11 TRIP row shortened without a log row', ARRAY(
    SELECT bt.trip_boat_id::text FROM busy_time bt JOIN boat b ON b.id = bt.boat_id
    WHERE bt.kind = 'TRIP' AND bt.busy_until <> bt.ends_at + make_interval(mins => b.turnaround_minutes)
      AND NOT EXISTS (SELECT 1 FROM rebuild_log l WHERE l.kind = 'turnaround_shortened' AND l.ref_id = bt.trip_boat_id::text)
    ORDER BY 1));

  -- V12 Rates
  PERFORM pg_temp.rb_check('V12 rates differ', ARRAY(
    SELECT format('%s rates for %s, %s for %s', a.n, a.cents, e.n, e.cents)
    FROM (SELECT count(*) AS n, coalesce(sum(guest_price_cents), 0) AS cents FROM boat_rate) a,
         (SELECT count(*) AS n, coalesce(sum(greatest(0, round(price::numeric * 100))), 0) AS cents FROM boat_pricing_tier) e
    WHERE a.n <> e.n OR a.cents <> e.cents));

  -- V13 Regions
  PERFORM pg_temp.rb_check('V13 active boat without a region', ARRAY(
    SELECT id::text FROM boat WHERE active AND region_id IS NULL ORDER BY 1));

  -- V14 Links
  PERFORM pg_temp.rb_check('V14 quote links differ', ARRAY(
    SELECT format('%s links, %s expected', a.n, e.n)
    FROM (SELECT count(*) AS n FROM legacy_quote_link) a,
         (SELECT count(DISTINCT b.public_token) AS n FROM booking b
          JOIN rebuild_booking_map m ON m.booking_id = b.id AND m.class = 'TRIP') e
    WHERE a.n <> e.n));
  PERFORM pg_temp.rb_check('V14 inbound email neither linked nor logged', ARRAY(
    SELECT ie.id::text FROM inbound_email ie
    WHERE ie.deal_id IS NOT NULL AND ie.inquiry_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM rebuild_log l WHERE l.kind = 'inbound_email_unlinked' AND l.ref_id = ie.id::text)
    ORDER BY 1));

  -- V15 History
  PERFORM pg_temp.rb_check('V15 history lost events', ARRAY(
    SELECT format('%s events, at least %s expected', a.n, e.n)
    FROM (SELECT count(*) AS n FROM event) a,
         (SELECT (SELECT count(*) FROM booking_event) + (SELECT count(*) FROM booking_status_history)
               + (SELECT count(*) FROM trip) AS n) e
    WHERE a.n < e.n));

  -- V16 Stages. The trip CHECKs did the rest.
  PERFORM pg_temp.rb_check('V16 reserved trip with nothing paid and no pay later', ARRAY(
    SELECT t.id::text FROM trip t
    WHERE t.stage = 'RESERVED' AND t.pay_later_reason IS NULL AND pg_temp.rb_paid(t.id) <= 0
    ORDER BY 1));
END
$verify$;
--> statement-breakpoint

-- =======================================================================================
-- L Late constraints (§7.2)
-- =======================================================================================

UPDATE "boat" SET "markup_percent" = 15 WHERE "markup_percent" IS NULL;
--> statement-breakpoint
ALTER TABLE "boat" ALTER COLUMN "markup_percent" SET DEFAULT 15, ALTER COLUMN "markup_percent" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "boat" ADD CONSTRAINT "boat_live_requires_region" CHECK (NOT "active" OR "region_id" IS NOT NULL);
--> statement-breakpoint
DROP FUNCTION pg_temp.rb_check(text, text[]), pg_temp.rb_cancel_reason(text), pg_temp.rb_close_reason(text),
  pg_temp.rb_channel(text), pg_temp.rb_paid(uuid), pg_temp.rb_phone_key(text), pg_temp.rb_phone(text), pg_temp.rb_digits(text),
  pg_temp.rb_email(text), pg_temp.rb_relay(text);
