-- The cutover's counts at 0087 (SCHEMA §13): what the migrations after the rebuild drop or
-- rewrite without asking, counted while it is all still there. Read-only. One query per
-- `-- # <title>` line, printed by `npm run db:rehearse -- --checks <ENV_NAME>` and by every
-- rehearsal, after the report. It needs the rebuild (0087) and reads columns 0094 drops, so
-- it runs only between 0087 and 0088. It prints counts, never a value.

-- # What 0094 drops without asking: values on record (decide before the night whether any is wanted)
-- Left out: the two crew flags and the notification switches, which every row has by default.
-- user.username is on every login, and nothing reads it now.
SELECT 'user.' || c.name AS "column", count(*) FILTER (WHERE c.held) AS rows_with_a_value
FROM "user" u
CROSS JOIN LATERAL (VALUES
  ('username', nullif(btrim(u.username::text), '') IS NOT NULL),
  ('address', nullif(btrim(u.address::text), '') IS NOT NULL),
  ('state', nullif(btrim(u.state::text), '') IS NOT NULL),
  ('country', nullif(btrim(u.country::text), '') IS NOT NULL),
  ('postal_code', nullif(btrim(u.postal_code::text), '') IS NOT NULL)
) AS c(name, held)
GROUP BY c.name
UNION ALL
SELECT 'boat.' || c.name, count(*) FILTER (WHERE c.held)
FROM boat b
CROSS JOIN LATERAL (VALUES
  ('special_instructions', nullif(btrim(b.special_instructions::text), '') IS NOT NULL),
  ('available_destinations', nullif(btrim(b.available_destinations::text), '') NOT IN ('{}', '[]')),
  ('showers', coalesce(nullif(btrim(b.showers::text), ''), '0') <> '0'),
  ('range', coalesce(nullif(btrim(b.range::text), ''), '0') <> '0'),
  ('minimum_charter_days', coalesce(nullif(btrim(b.minimum_charter_days::text), ''), '0') NOT IN ('0', '1'))
) AS c(name, held)
GROUP BY c.name
ORDER BY 1;

-- # Before 0095: who trips and leads are assigned to, and commissions owed (compare with the same lines at 0107)
SELECT 'trips assigned to someone' AS what, count(*) AS n FROM trip WHERE staff_user_id IS NOT NULL
UNION ALL
SELECT 'trips assigned to a login that is not an admin', count(*)
FROM trip t JOIN "user" u ON u.id = t.staff_user_id
WHERE NOT (string_to_array(coalesce(u.role, ''), ',') && ARRAY['admin', 'superadmin'])
UNION ALL
SELECT 'leads assigned to someone', count(*) FROM inquiry WHERE staff_user_id IS NOT NULL
UNION ALL
SELECT 'leads assigned to a login that is not an admin', count(*)
FROM inquiry i JOIN "user" u ON u.id = i.staff_user_id
WHERE NOT (string_to_array(coalesce(u.role, ''), ',') && ARRAY['admin', 'superadmin'])
UNION ALL
SELECT 'commissions OWED with a rate (0095 may cancel these)', count(*)
FROM commission WHERE status = 'OWED' AND rate_bps IS NOT NULL
UNION ALL
SELECT 'commissions OWED, fixed amount (kept)', count(*)
FROM commission WHERE status = 'OWED' AND rate_bps IS NULL;

-- # Logins and Stripe: what 0088 and 0102 look at
SELECT 'logins whose status is not ACTIVE (the pre-drop fix needs --inactive-logins)' AS what, count(*) AS n
FROM "user" WHERE status::text <> 'ACTIVE'
UNION ALL
SELECT 'logins with a Stripe customer id on no customer (the pre-drop fix exports and clears these)', count(*)
FROM "user" u
WHERE nullif(btrim(u.stripe_customer_id), '') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM customer c WHERE c.stripe_customer_id = btrim(u.stripe_customer_id))
UNION ALL
SELECT 'reviews (the pre-drop fix needs --delete-reviews)', count(*) FROM review;
