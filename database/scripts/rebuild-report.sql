-- The rebuild report (SCHEMA §10). Read-only: run it after 0087 on a rehearsal branch, on
-- redesign, or on prod at cutover, before 0088 drops the legacy tables it compares with.
-- `npm run db:rehearse -- --report <ENV_NAME>` prints it; any SQL client runs it too.
-- Each section starts with a "-- # " line.

-- # Log: rows per kind
SELECT kind, count(*) AS rows
FROM rebuild_log
GROUP BY kind
ORDER BY kind;

-- # Log: every row, by kind
SELECT kind, ref_table, ref_id, detail
FROM rebuild_log
ORDER BY kind, id;

-- # Trips per stage (after), by their bookings' old statuses (before)
SELECT t.stage AS after, s.before, count(*) AS trips
FROM trip t
CROSS JOIN LATERAL (
  SELECT string_agg(DISTINCT b.booking_status::text, ' + ' ORDER BY b.booking_status::text) AS before
  FROM trip_boat tb JOIN booking b ON b.id = tb.id
  WHERE tb.trip_id = t.id) s
GROUP BY t.stage, s.before
ORDER BY array_position(ARRAY['REQUESTED','QUOTED','RESERVED','CONFIRMED','COMPLETED','LOST','CANCELLED'], t.stage), s.before;

-- # Money per sail month (region-local), before and after
WITH sail AS (
  SELECT t.id AS trip_id,
    to_char(min(tb.starts_at AT TIME ZONE coalesce(r.timezone, 'America/New_York')), 'YYYY-MM') AS month
  FROM trip t JOIN trip_boat tb ON tb.trip_id = t.id LEFT JOIN region r ON r.id = t.region_id
  GROUP BY t.id),
before AS (
  -- The old total of the boats still on (all of them when none is), or the sheet's GMV for
  -- a boat with no price; and the old net paid.
  SELECT m.trip_id,
    coalesce(sum(coalesce(
        bp.total_amount_cents - CASE WHEN bp.service_fee_waived THEN coalesce(bp.service_fee_cents, 0) ELSE 0 END,
        CASE WHEN o.gmv_cents > 0 THEN o.gmv_cents END))
      FILTER (WHERE m.member_active OR NOT EXISTS (
        SELECT 1 FROM rebuild_booking_map x WHERE x.trip_id = m.trip_id AND x.member_active)), 0) AS total_cents,
    sum(m.kept_cents) AS net_paid_cents
  FROM rebuild_booking_map m
  LEFT JOIN booking_pricing bp ON bp.booking_id = m.booking_id
  LEFT JOIN booking_ops o ON o.booking_id = m.booking_id
  WHERE m.class = 'TRIP'
  GROUP BY m.trip_id),
after AS (
  SELECT t.id AS trip_id,
    coalesce((SELECT sum(l.amount_cents) FROM trip_line l WHERE l.trip_id = t.id), 0) AS total_cents,
    coalesce((SELECT sum(p.amount_cents) FROM payment p WHERE p.trip_id = t.id AND p.state = 'SUCCEEDED'
              AND p.id <> md5('payment:outside:' || t.id)::uuid), 0)
      - coalesce((SELECT sum(f.amount_cents) FROM refund f JOIN payment p ON p.id = f.payment_id
                  WHERE p.trip_id = t.id AND f.status = 'SUCCEEDED'), 0)
      - coalesce((SELECT sum(d.amount_cents) FROM dispute d JOIN payment p ON p.id = d.payment_id
                  WHERE p.trip_id = t.id AND d.status = 'LOST'), 0) AS paid_cents,
    coalesce((SELECT p.amount_cents FROM payment p WHERE p.id = md5('payment:outside:' || t.id)::uuid), 0) AS outside_cents
  FROM trip t)
SELECT s.month, count(*) AS trips,
  sum(b.total_cents) AS total_before, sum(a.total_cents) AS total_after,
  sum(b.net_paid_cents) AS paid_before, sum(a.paid_cents) AS paid_after,
  sum(a.outside_cents) AS paid_outside_app
FROM sail s JOIN before b ON b.trip_id = s.trip_id JOIN after a ON a.trip_id = s.trip_id
GROUP BY s.month
ORDER BY s.month;

-- # House-account boats with trips
SELECT b.name AS boat, b.region_id AS region, b.active,
  count(DISTINCT tb.trip_id) AS trips,
  count(DISTINCT tb.trip_id) FILTER (WHERE t.stage IN ('REQUESTED','QUOTED','RESERVED','CONFIRMED')) AS open_trips
FROM boat b
JOIN owner_account oa ON oa.id = b.owner_account_id AND oa.is_house
JOIN trip_boat tb ON tb.boat_id = b.id
JOIN trip t ON t.id = tb.trip_id
GROUP BY b.id, b.name, b.region_id, b.active
ORDER BY open_trips DESC, trips DESC, b.name;

-- # Rates with no net on non-house boats
SELECT oa.name AS owner, b.name AS boat, r.unit, r.quantity, r.guest_price_cents, r.is_active
FROM boat_rate r
JOIN boat b ON b.id = r.boat_id
JOIN owner_account oa ON oa.id = b.owner_account_id
WHERE NOT oa.is_house AND r.owner_net_cents IS NULL
ORDER BY oa.name, b.name, r.unit, r.quantity;

-- # Customers with 2 or more trips (a check of the merge)
SELECT c.name, c.email, c.phone, c.source, c.user_id IS NOT NULL AS has_account,
  count(*) AS trips, min(t.number) AS first_trip, max(t.number) AS last_trip
FROM customer c JOIN trip t ON t.customer_id = c.id
GROUP BY c.id, c.name, c.email, c.phone, c.source, c.user_id
HAVING count(*) >= 2
ORDER BY trips DESC, c.name;

-- # Inquiries per status and channel
SELECT status, channel, count(*) AS inquiries
FROM inquiry
GROUP BY status, channel
ORDER BY array_position(ARRAY['NEW','REPLIED','CONVERTED','CLOSED'], status), channel;

-- # Trips whose sheet source 0107 leaves to staff (a marketplace on one side only)
-- 0107 gives migrated trips the old sheet's source back, but never moves one into or out of
-- a marketplace: that changes the service fee, so staff change these in the trip's details,
-- which redraft the lines. Like the rest of this report it runs before 0107 renames channel.
SELECT t.number, t.stage, t.channel, s.sheet_sources
FROM trip t
CROSS JOIN LATERAL (
  SELECT string_agg(ov.o, ' + ' ORDER BY mb.n) AS sheet_sources,
    bool_or(ov.o ~* 'boatsetter|getmyboat|\mgmb\M|bach') AS names_marketplace
  FROM event e
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(e.data->'members', '[]'::jsonb)) WITH ORDINALITY AS mb(member, n)
  CROSS JOIN LATERAL (SELECT nullif(btrim(mb.member->'ops'->>'sourceOverride'), '') AS o) ov
  WHERE e.trip_id = t.id AND e.type = 'trip.migrated' AND ov.o IS NOT NULL) s
WHERE s.names_marketplace <> (t.channel IN ('BOATSETTER', 'GETMYBOAT'))
ORDER BY t.number;
