-- The cutover's lists at 0107 (SCHEMA §13): who the first scheduled runs would write to, what
-- the first owner-payouts run would pull back, and what the new rules refuse. Read-only. One
-- query per `-- # <title>` line, printed by `npm run db:rehearse -- --checks <ENV_NAME>` and
-- at the end of every rehearsal. It needs the whole chain (0107).
--
-- The windows are counted from now(), as the jobs count them, so run it again on the night.
-- The hour gates (9:00 and 10:00 local) are left out on purpose: each list is what goes on
-- the first run after that hour. The output names guests, owners and captains: keep it out
-- of git.

-- # Where the clock stands in each region with trips (promote while every one is between 0:00 and 9:00)
SELECT r.name AS region, r.timezone,
  to_char(now() AT TIME ZONE r.timezone, 'Dy HH24:MI') AS local_now,
  to_char(now() AT TIME ZONE 'UTC', 'Dy HH24:MI') AS utc_now,
  (extract(hour FROM now() AT TIME ZONE r.timezone) < 9) AS guest_mail_gate_closed,
  count(*) FILTER (WHERE t.stage IN ('RESERVED', 'CONFIRMED')) AS booked_trips_ahead,
  count(*) FILTER (WHERE t.stage = 'COMPLETED') AS completed_trips
FROM region r
JOIN trip t ON t.region_id = r.id
WHERE t.stage IN ('RESERVED', 'CONFIRMED', 'COMPLETED')
GROUP BY r.id, r.name, r.timezone
ORDER BY r.name;

-- # Trip figures: filled or not (the balance list below is only right once they are)
SELECT count(*) AS trips,
  count(f.trip_id) AS with_figures,
  count(*) FILTER (WHERE t.figures_stale_at IS NOT NULL) AS marked_behind
FROM trip t LEFT JOIN trip_figures f ON f.trip_id = t.id;

-- # First tick, from 9:00 local: trip details to the guest of each boat starting within 48 hours
SELECT 'KOS-' || t.number AS trip, t.stage, b.name AS boat,
  to_char(tb.starts_at AT TIME ZONE coalesce(r.timezone, 'America/New_York'), 'Dy Mon DD HH24:MI') AS starts_local,
  c.name AS guest, coalesce(c.email, '(no email: nothing is sent)') AS guest_email
FROM trip_boat tb
JOIN trip t ON t.id = tb.trip_id
JOIN boat b ON b.id = tb.boat_id
JOIN customer c ON c.id = t.customer_id
LEFT JOIN region r ON r.id = t.region_id
WHERE t.stage IN ('RESERVED', 'CONFIRMED')
  AND NOT t.hidden_until_paid
  AND tb.removed_at IS NULL
  AND tb.starts_at > now()
  AND tb.starts_at <= now() + interval '48 hours'
ORDER BY tb.starts_at;

-- # First tick, from 10:00 local: thank-you to the guest of each trip that ended 1 to 3 days ago
SELECT 'KOS-' || t.number AS trip, t.stage,
  to_char(e.last_end AT TIME ZONE coalesce(r.timezone, 'America/New_York'), 'Dy Mon DD HH24:MI') AS ended_local,
  c.name AS guest, coalesce(c.email, '(no email: nothing is sent)') AS guest_email
FROM trip t
JOIN customer c ON c.id = t.customer_id
LEFT JOIN region r ON r.id = t.region_id
CROSS JOIN LATERAL (
  SELECT max(tb.ends_at) AS last_end FROM trip_boat tb WHERE tb.trip_id = t.id AND tb.removed_at IS NULL
) e
-- Reserved and Confirmed too: the same tick completes a trip that has ended, then thanks its guest.
WHERE t.stage IN ('RESERVED', 'CONFIRMED', 'COMPLETED')
  AND NOT t.hidden_until_paid
  AND NOT t.no_show
  AND e.last_end <= now() - interval '1 day'
  AND e.last_end >= now() - interval '3 days'
ORDER BY e.last_end;

-- # First tick, from 9:00 local: balance reminders, balance due today, and overdue alerts to the team (needs the figures)
SELECT 'KOS-' || t.number AS trip, t.stage, f.due_on,
  CASE
    WHEN today.d < f.due_on THEN 'reminder to the guest'
    WHEN today.d = f.due_on THEN 'balance due today, to the guest'
    ELSE 'overdue alert to the team'
  END AS message,
  f.balance_cents, f.clearing_cents,
  c.name AS guest, coalesce(c.email, '(no email)') AS guest_email
FROM trip t
JOIN trip_figures f ON f.trip_id = t.id
JOIN customer c ON c.id = t.customer_id
CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE f.timezone)::date AS d) today
CROSS JOIN (SELECT balance_reminder_days FROM app_setting LIMIT 1) s
WHERE t.stage IN ('RESERVED', 'CONFIRMED', 'COMPLETED')
  AND NOT t.hidden_until_paid
  AND t.pay_later_set_at IS NULL
  AND f.balance_cents > f.clearing_cents
  AND f.due_on IS NOT NULL
  AND today.d >= f.due_on - s.balance_reminder_days
  AND today.d <= f.due_on + 3
ORDER BY f.due_on, t.number;

-- # First tick: Reserved trips starting soon that the team is alerted about (not yet Confirmed)
SELECT 'KOS-' || t.number AS trip,
  to_char(s.first_start AT TIME ZONE coalesce(r.timezone, 'America/New_York'), 'Dy Mon DD HH24:MI') AS starts_local,
  bool_and(tb.owner_confirmed_at IS NOT NULL) AS every_owner_ok,
  bool_and(tb.captain_user_id IS NOT NULL) AS every_boat_has_a_captain
FROM trip t
LEFT JOIN region r ON r.id = t.region_id
JOIN trip_boat tb ON tb.trip_id = t.id AND tb.removed_at IS NULL
CROSS JOIN LATERAL (
  SELECT min(x.starts_at) AS first_start FROM trip_boat x WHERE x.trip_id = t.id AND x.removed_at IS NULL
) s
CROSS JOIN (SELECT not_confirmed_alert_hours FROM app_setting LIMIT 1) a
WHERE t.stage = 'RESERVED'
  AND NOT t.hidden_until_paid
  AND s.first_start > now()
  AND s.first_start <= now() + make_interval(hours => a.not_confirmed_alert_hours)
GROUP BY t.id, t.number, s.first_start, r.timezone
ORDER BY s.first_start;

-- # Trips stuck at Reserved with every owner's OK and a captain (re-save one owner OK on each)
SELECT 'KOS-' || t.number AS trip, min(tb.starts_at) AS first_start
FROM trip t
JOIN trip_boat tb ON tb.trip_id = t.id AND tb.removed_at IS NULL
WHERE t.stage = 'RESERVED'
GROUP BY t.id, t.number
HAVING bool_and(tb.owner_confirmed_at IS NOT NULL AND tb.captain_user_id IS NOT NULL)
ORDER BY 2;

-- # First tick: owners with an open ask (reminders and "no answer" follow; none is expected after the rebuild)
SELECT 'KOS-' || t.number AS trip, b.name AS boat, o.name AS owner, tb.owner_asked_at, tb.owner_answer_due_at
FROM trip_boat tb
JOIN trip t ON t.id = tb.trip_id
JOIN boat b ON b.id = tb.boat_id
JOIN owner_account o ON o.id = tb.owner_account_id
WHERE tb.owner_asked_at IS NOT NULL
  AND tb.owner_confirmed_at IS NULL
  AND tb.owner_declined_at IS NULL
  AND tb.removed_at IS NULL
  AND tb.starts_at > now()
ORDER BY tb.owner_answer_due_at;

-- # Daily run (13:00 UTC): captains reminded of a boat starting in the next 48 hours
SELECT 'KOS-' || t.number AS trip, b.name AS boat,
  to_char(tb.starts_at AT TIME ZONE coalesce(r.timezone, 'America/New_York'), 'Dy Mon DD HH24:MI') AS starts_local,
  u.name AS captain, u.email AS captain_email
FROM trip_boat tb
JOIN trip t ON t.id = tb.trip_id
JOIN boat b ON b.id = tb.boat_id
JOIN "user" u ON u.id = tb.captain_user_id
LEFT JOIN region r ON r.id = t.region_id
WHERE t.stage IN ('RESERVED', 'CONFIRMED')
  AND NOT t.hidden_until_paid
  AND tb.removed_at IS NULL
  AND tb.starts_at > now()
  AND tb.starts_at <= now() + interval '48 hours'
ORDER BY tb.starts_at;

-- # Daily run (13:00 UTC), close-stale-leads: open leads it closes as "no answer" (quiet 21 days, or a fixed date passed with nothing since)
WITH lead AS (
  SELECT i.id, i.status, i.preferred_date, i.date_flexible,
    coalesce(r.timezone, 'America/New_York') AS tz,
    greatest(i.updated_at,
      coalesce((SELECT max(e.created_at) FROM event e WHERE e.inquiry_id = i.id), i.created_at),
      coalesce((SELECT max(m.created_at) FROM message m WHERE m.inquiry_id = i.id), i.created_at)
    ) AS last_activity
  FROM inquiry i
  LEFT JOIN region r ON r.id = i.region_id
  WHERE i.status IN ('NEW', 'REPLIED')
), judged AS (
  SELECT lead.*,
    (preferred_date IS NOT NULL AND date_flexible IS NOT TRUE
      AND preferred_date < (now() AT TIME ZONE tz)::date
      AND last_activity < ((preferred_date + 1)::timestamp AT TIME ZONE tz)) AS date_passed,
    (last_activity <= now() - interval '21 days') AS quiet
  FROM lead
)
SELECT 'open leads (New or Replied)' AS what, count(*) AS n FROM judged
UNION ALL
SELECT 'closed on the first daily run: the date passed', count(*) FROM judged WHERE date_passed
UNION ALL
SELECT 'closed on the first daily run: quiet for 21 days', count(*) FROM judged WHERE quiet AND NOT date_passed
UNION ALL
SELECT 'left open', count(*) FROM judged WHERE NOT quiet AND NOT date_passed;

-- # Hourly marketing sync (first run at :30 after the promote): customers whose consent or unsubscribe is pushed to Resend (no email is sent; nobody is added without consent on record)
SELECT 'waiting to be pushed' AS what, count(*) AS n
FROM customer c
WHERE c.resend_synced_at IS NULL AND c.email IS NOT NULL
  AND (c.marketing_consent_at IS NOT NULL OR c.marketing_unsubscribed_at IS NOT NULL OR c.resend_contact_id IS NOT NULL)
UNION ALL
SELECT 'of them subscribed (added to the Resend audience, or kept there)', count(*)
FROM customer c
WHERE c.resend_synced_at IS NULL AND c.email IS NOT NULL
  AND c.marketing_consent_at IS NOT NULL
  AND (c.marketing_unsubscribed_at IS NULL OR c.marketing_unsubscribed_at < c.marketing_consent_at)
UNION ALL
SELECT 'of them not subscribed (marked unsubscribed in Resend)', count(*)
FROM customer c
WHERE c.resend_synced_at IS NULL AND c.email IS NOT NULL
  AND (c.marketing_consent_at IS NOT NULL OR c.marketing_unsubscribed_at IS NOT NULL OR c.resend_contact_id IS NOT NULL)
  AND NOT (c.marketing_consent_at IS NOT NULL
    AND (c.marketing_unsubscribed_at IS NULL OR c.marketing_unsubscribed_at < c.marketing_consent_at));

-- # Boats whose insurance date has passed: nobody can book or quote them from the switch (Luke decides each)
SELECT b.name AS boat, o.name AS owner, b.active AS live_on_the_site,
  (b.insurance_expiry AT TIME ZONE 'UTC')::date AS insurance_expiry,
  (SELECT count(*) FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id
    WHERE tb.boat_id = b.id AND tb.removed_at IS NULL AND tb.starts_at > now()
      AND t.stage IN ('QUOTED', 'RESERVED', 'CONFIRMED')) AS trips_ahead
FROM boat b
JOIN owner_account o ON o.id = b.owner_account_id
WHERE b.insurance_expiry < now()
ORDER BY b.active DESC, b.insurance_expiry;

-- # Daily run: live boats whose insurance ends within 30 days (their owners and the team are emailed)
SELECT b.name AS boat, o.name AS owner, o.is_house AS kos_fleet,
  (b.insurance_expiry AT TIME ZONE 'UTC')::date AS insurance_expiry
FROM boat b
JOIN owner_account o ON o.id = b.owner_account_id
WHERE b.active
  AND b.insurance_expiry > now()
  AND b.insurance_expiry <= now() + interval '30 days'
ORDER BY b.insurance_expiry;

-- # Owner statements (sent by themselves on the 1st to 3rd): owners with a trip or a payout last month
WITH month AS (
  SELECT date_trunc('month', now() AT TIME ZONE 'America/New_York') - interval '1 month' AS starts,
         date_trunc('month', now() AT TIME ZONE 'America/New_York') AS ends
), with_trip AS (
  SELECT tb.owner_account_id, count(*) AS trip_boats
  FROM trip_boat tb
  JOIN trip t ON t.id = tb.trip_id
  LEFT JOIN region r ON r.id = t.region_id
  CROSS JOIN month m
  WHERE NOT t.hidden_until_paid
    AND (tb.starts_at AT TIME ZONE coalesce(r.timezone, 'America/New_York')) >= m.starts
    AND (tb.starts_at AT TIME ZONE coalesce(r.timezone, 'America/New_York')) < m.ends
    AND ((tb.removed_at IS NULL AND t.stage IN ('RESERVED', 'CONFIRMED', 'COMPLETED'))
      OR (coalesce(tb.owner_pay_cents, 0) > 0 AND (t.stage = 'CANCELLED' OR tb.removed_at IS NOT NULL)))
  GROUP BY tb.owner_account_id
), with_payout AS (
  SELECT p.owner_account_id, count(*) AS payouts
  FROM owner_payout p
  CROSS JOIN month m
  WHERE p.status = 'PAID'
    AND (p.paid_at AT TIME ZONE 'America/New_York') >= m.starts
    AND (p.paid_at AT TIME ZONE 'America/New_York') < m.ends
  GROUP BY p.owner_account_id
)
SELECT o.name AS owner, to_char((SELECT starts FROM month), 'Mon YYYY') AS statement_month,
  coalesce(wt.trip_boats, 0) AS trip_boats, coalesce(wp.payouts, 0) AS payouts,
  coalesce(
    (SELECT string_agg(u.email, ', ' ORDER BY u.email)
       FROM owner_account_member m JOIN "user" u ON u.id = m.user_id
      WHERE m.owner_account_id = o.id AND m.role::text = 'OWNER'),
    o.contact_email,
    '(nobody: nothing is sent)') AS sent_to
FROM owner_account o
LEFT JOIN with_trip wt ON wt.owner_account_id = o.id
LEFT JOIN with_payout wp ON wp.owner_account_id = o.id
WHERE NOT o.is_house
  AND (wt.owner_account_id IS NOT NULL OR wp.owner_account_id IS NOT NULL)
ORDER BY o.name;

-- # Owner payouts, first run (15:00 UTC): held money it would pull back from a PREVIOUS owner (expect none)
SELECT 'KOS-' || t.number AS trip, b.name AS boat,
  was.name AS held_for, now_owner.name AS trip_boat_owner_now,
  sum(p.amount_cents - p.reversed_cents) AS cents_pulled_back
FROM owner_payout p
JOIN trip_boat tb ON tb.id = p.trip_boat_id
JOIN trip t ON t.id = tb.trip_id
JOIN boat b ON b.id = tb.boat_id
JOIN owner_account was ON was.id = p.owner_account_id
JOIN owner_account now_owner ON now_owner.id = tb.owner_account_id
WHERE p.status = 'HELD'
  AND p.owner_account_id <> tb.owner_account_id
GROUP BY t.number, b.name, was.name, now_owner.name
ORDER BY t.number;

-- # Owner payouts, first run: held money above the trip boat's owner pay, which it would pull back (expect none)
WITH pos AS (
  SELECT tb.id, tb.trip_id, tb.boat_id, tb.owner_account_id,
    coalesce(tb.owner_pay_cents, 0) AS owed,
    coalesce(sum(p.amount_cents - p.reversed_cents) FILTER (WHERE p.status = 'PAID'), 0) AS paid,
    coalesce(sum(p.amount_cents - p.reversed_cents)
      FILTER (WHERE p.status = 'HELD' AND p.owner_account_id = tb.owner_account_id), 0) AS held,
    coalesce(sum(p.amount_cents - p.reversed_cents)
      FILTER (WHERE p.status = 'PENDING' AND p.owner_account_id = tb.owner_account_id), 0) AS pending
  FROM trip_boat tb
  JOIN owner_payout p ON p.trip_boat_id = tb.id
  GROUP BY tb.id
)
SELECT 'KOS-' || t.number AS trip, t.stage, b.name AS boat, o.name AS owner,
  pos.owed AS owner_pay_cents, pos.paid AS paid_cents, pos.held AS held_cents, pos.pending AS pending_cents,
  least(pos.held, pos.paid + pos.held + pos.pending - pos.owed) AS cents_pulled_back
FROM pos
JOIN trip t ON t.id = pos.trip_id
JOIN boat b ON b.id = pos.boat_id
JOIN owner_account o ON o.id = pos.owner_account_id
WHERE pos.held > 0
  AND pos.owed - pos.paid - pos.held - pos.pending < 0
ORDER BY t.number;

-- # Owner payouts: what is on record (nothing is released until a super admin approves the details and releases the pay)
SELECT p.status, p.method::text AS method, count(*) AS payout_rows,
  sum(p.amount_cents - p.reversed_cents) AS net_cents,
  count(*) FILTER (WHERE tb.owner_pay_released_at IS NOT NULL) AS on_released_trip_boats
FROM owner_payout p
JOIN trip_boat tb ON tb.id = p.trip_boat_id
GROUP BY p.status, p.method
ORDER BY p.status, 2;

-- # Owners whose payout details wait for a super admin's approval (no owner is paid before it)
SELECT o.name AS owner, o.payout_method::text AS payout_method,
  (o.stripe_account_id IS NOT NULL) AS has_direct_deposit,
  (nullif(btrim(o.zelle_contact), '') IS NOT NULL) AS has_zelle
FROM owner_account o
WHERE NOT o.is_house
  AND o.payout_approved_at IS NULL
  AND (o.stripe_account_id IS NOT NULL OR nullif(btrim(o.zelle_contact), '') IS NOT NULL)
ORDER BY o.name;

-- # Guests with a quote or a balance open who can't sign in on their own (old links now ask for a login)
SELECT 'KOS-' || t.number AS trip, t.stage, c.name AS guest,
  CASE
    WHEN c.email IS NULL AND c.relay_email IS NOT NULL THEN 'only a marketplace relay address'
    WHEN c.email IS NULL THEN 'no email on record'
    ELSE 'has an email, no login yet: signs up with ' || c.email
  END AS way_in,
  EXISTS (SELECT 1 FROM legacy_quote_link l WHERE l.trip_id = t.id) AS has_an_old_proposal_link
FROM trip t
JOIN customer c ON c.id = t.customer_id
WHERE t.stage IN ('QUOTED', 'RESERVED', 'CONFIRMED')
  AND NOT t.hidden_until_paid
  AND c.user_id IS NULL
ORDER BY (c.email IS NOT NULL), t.number;

-- # After 0095: assignments and commissions (compare with the lines printed at 0087)
SELECT 'trips assigned to someone' AS what, count(*) AS n FROM trip WHERE staff_user_id IS NOT NULL
UNION ALL
SELECT 'leads assigned to someone', count(*) FROM inquiry WHERE staff_user_id IS NOT NULL
UNION ALL
SELECT 'commissions cancelled by 0095', count(*) FROM commission
WHERE status = 'CANCELLED' AND note LIKE 'Cancelled: the %'
UNION ALL
SELECT 'commissions still OWED', count(*) FROM commission WHERE status = 'OWED';

-- # Super admins (refunds, owner pay, settings and the team all need one)
SELECT u.name, u.email, u.role
FROM "user" u
WHERE u.banned IS NOT TRUE AND 'superadmin' = ANY (string_to_array(u.role, ','))
ORDER BY lower(u.email);

-- # Messages made in the last 2 hours (on a rehearsal copy: what a local run of tick and daily just wrote; on prod after the promote: what really went)
SELECT to_char(m.created_at AT TIME ZONE 'UTC', 'HH24:MI') AS utc, m.channel, m.template,
  m.to_address AS meant_for, coalesce(m.redirected_to, '') AS redirected_to,
  m.status, coalesce(m.skipped_reason, '') AS skipped,
  coalesce('KOS-' || t.number, '') AS trip
FROM message m
LEFT JOIN trip t ON t.id = m.trip_id
WHERE m.created_at > now() - interval '2 hours'
ORDER BY m.created_at, m.template;
