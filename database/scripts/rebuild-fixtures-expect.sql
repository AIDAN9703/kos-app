-- What rebuild-fixtures.sql must produce (SCHEMA §8–§11). rehearse-rebuild.ts runs it on a
-- --fixtures rehearsal after the rebuild, in a transaction it rolls back. It RAISEs on the
-- first outcome that differs, so a change to 0087 that breaks one of the rules fails the
-- rehearsal even where no V-check would notice (most of them compare the new rows with the
-- temp tables the steps read). The numbers are worked out in rebuild-fixtures.sql.
--
-- Rows are named by fixture key ('b:1a' is the booking pg_temp.fx('b:1a')). A reference
-- 'fx:<key>' is a fixture id; 'md5:<key>' is a deterministic id (§8.1).

CREATE OR REPLACE FUNCTION pg_temp.fx(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$f$ SELECT ('f1f7' || substr(md5('fixture:' || k), 5))::uuid $f$;

CREATE OR REPLACE FUNCTION pg_temp.ref(r text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$f$ SELECT CASE WHEN r LIKE 'fx:%' THEN pg_temp.fx(substr(r, 4)) WHEN r LIKE 'md5:%' THEN md5(substr(r, 5))::uuid END $f$;

CREATE OR REPLACE FUNCTION pg_temp.expect(what text, got text, want text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'Fixture outcome: % is %, expected %', what, coalesce(got, 'nothing'), coalesce(want, 'nothing');
  END IF;
END
$f$;

DO $expect$
DECLARE r record;
BEGIN
  -- Trips (§8.6, §8.8): stage, total (Σ lines, refund credits included), fee rate, channel,
  -- and whether pay later is set.
  FOR r IN SELECT * FROM (VALUES
    ('group:1',     'RESERVED',  239776, 399, 'WEBSITE',    false),  -- 1. one session; 15000 credit
    ('group:15',    'RESERVED',   81112, 399, 'WEBSITE',    false),  -- 15. 48000 + 1915 fee + 31197 kept
    ('b:d1',        'COMPLETED',  60000, 399, 'WEBSITE',    false),  -- no bps: 2300 / 57700 → 399
    ('b:d2',        'COMPLETED',  72793, 399, 'WEBSITE',    false),
    ('b:d3',        'COMPLETED',  50000, 399, 'WEBSITE',    false),
    ('b:d4',        'COMPLETED',  40000, 399, 'WEBSITE',    false),
    ('b:r1',        'COMPLETED',      0, 399, 'WEBSITE',    false),  -- 4. 30000 synthesized refund, all credited
    ('b:r2',        'COMPLETED',  33000, 399, 'WEBSITE',    false),  -- 5. 5000 + 2000 credits
    ('b:r3',        'COMPLETED',  20000, 399, 'WEBSITE',    false),  -- 6. paid twice: no credit
    ('b:r4',        'COMPLETED',  17000, 399, 'WEBSITE',    false),  -- 6. straddles: 3000 credit
    ('b:s1',        'COMPLETED', 100000,   0, 'PHONE',      false),  -- 12. fee waived: 0 bps
    ('b:s2',        'COMPLETED',  90000,   0, 'GETMYBOAT',  false),  -- 12. GMV only; marketplace: 0 bps
    ('b:c1',        'COMPLETED',  70000, 399, 'WEBSITE',    false),
    ('b:c2',        'COMPLETED',  60000, 399, 'WEBSITE',    false),
    ('b:bk1',       'COMPLETED',  51995, 399, 'WEBSITE',    false),
    ('b:m2',        'COMPLETED',  80000,   0, 'GETMYBOAT',  false),
    ('b:m3',        'COMPLETED',  51995,   0, 'BOATSETTER', false),  -- the old fee line stays; the rate is 0
    ('b:h1',        'COMPLETED',  30000, 399, 'WEBSITE',    false),
    ('b:h2',        'COMPLETED',  25000, 399, 'WEBSITE',    false),
    ('b:f1',        'RESERVED',   40000, 399, 'WEBSITE',    false),  -- completed, but ends ahead
    ('b:t10a',      'RESERVED',   77992, 399, 'WEBSITE',    false),
    ('b:t10b',      'RESERVED',   50000,   0, 'PHONE',      true),   -- 16. booked with $0
    ('b:rf',        'RESERVED',       0, 399, 'WEBSITE',    true),   -- 16. paid, then refunded in full
    ('b:p1',        'QUOTED',     39516, 399, 'WEBSITE',    false),  -- 13. clearing
    ('b:p2',        'QUOTED',     31197, 399, 'WEBSITE',    false),  -- 14. open checkouts
    ('b:p3',        'QUOTED',     10000, 399, 'WEBSITE',    false),  -- 17. paid, not reserved; 1000 adjustment
    ('b:p4',        'CANCELLED',  25000, 399, 'WEBSITE',    false),  -- 17. paid, date passed
    ('b:p5',        'QUOTED',     20000, 399, 'WEBSITE',    false),  -- 13. clearing, but the date was taken
    ('b:q1',        'QUOTED',     47880, 399, 'WEBSITE',    false),  -- 24. 4000 discount line
    ('b:q2',        'QUOTED',     46796, 399, 'WEBSITE',    false),
    ('group:mixed', 'RESERVED',   50000, 399, 'WEBSITE',    false),
    ('b:8a',        'REQUESTED',      0, 399, 'WEBSITE',    false),  -- 8. no price
    ('b:8b',        'LOST',           0, 399, 'WEBSITE',    false),
    ('b:9a',        'REQUESTED',  62394, 399, 'WEBSITE',    false)   -- 9. priced, unpublished
  ) v(k, stage, total, bps, channel, pay_later) LOOP
    PERFORM pg_temp.expect('trip ' || r.k || ' stage', (SELECT stage FROM trip WHERE id = pg_temp.fx(r.k)), r.stage);
    PERFORM pg_temp.expect('trip ' || r.k || ' total',
      (SELECT coalesce(sum(amount_cents), 0)::text FROM trip_line WHERE trip_id = pg_temp.fx(r.k)), r.total::text);
    PERFORM pg_temp.expect('trip ' || r.k || ' service_fee_bps',
      (SELECT service_fee_bps::text FROM trip WHERE id = pg_temp.fx(r.k)), r.bps::text);
    PERFORM pg_temp.expect('trip ' || r.k || ' channel', (SELECT channel FROM trip WHERE id = pg_temp.fx(r.k)), r.channel);
    PERFORM pg_temp.expect('trip ' || r.k || ' pay later',
      (SELECT (pay_later_reason IS NOT NULL)::text FROM trip WHERE id = pg_temp.fx(r.k)), r.pay_later::text);
  END LOOP;

  PERFORM pg_temp.expect('trip b:p4 cancel_reason', (SELECT cancel_reason FROM trip WHERE id = pg_temp.fx('b:p4')), 'OTHER');
  PERFORM pg_temp.expect('trip b:8b lost_reason', (SELECT lost_reason FROM trip WHERE id = pg_temp.fx('b:8b')), 'NO_ANSWER');
  PERFORM pg_temp.expect('trip group:1 brought by', (SELECT brought_by_broker_id::text FROM trip WHERE id = pg_temp.fx('group:1')),
    md5('broker:agent:agent a')::uuid::text);

  -- Guest notes keep the guest's message and requests (once across a party).
  FOR r IN SELECT * FROM (VALUES
    ('b:8a', 'Is it free?'),
    ('b:9a', E'Bachelorette party\n\nNeed a DJ'),
    ('group:1', 'Birthday cake on board'),
    ('b:d1', NULL)
  ) v(k, notes) LOOP
    PERFORM pg_temp.expect('trip ' || r.k || ' guest_notes', (SELECT guest_notes FROM trip WHERE id = pg_temp.fx(r.k)), r.notes);
  END LOOP;
  PERFORM pg_temp.expect('trip b:8a migrated event customerMessage',
    (SELECT data->'members'->0->>'customerMessage' FROM event WHERE id = md5('event:migrated:' || pg_temp.fx('b:8a'))::uuid),
    'Is it free?');

  -- Trip boats (§8.7, §8.8): the dropped boat, its kept money, and owner pay.
  PERFORM pg_temp.expect('trip boat b:15b removed_reason',
    (SELECT removed_reason FROM trip_boat WHERE id = pg_temp.fx('b:15b') AND removed_at IS NOT NULL), 'Guest changed plans');
  PERFORM pg_temp.expect('kept line of b:15b',
    (SELECT amount_cents || ' on ' || trip_boat_id FROM trip_line WHERE id = md5('line:kept:' || pg_temp.fx('b:15b'))::uuid),
    '31197 on ' || pg_temp.fx('b:15b'));
  PERFORM pg_temp.expect('trip boat b:1a owner pay', (SELECT owner_pay_cents::text FROM trip_boat WHERE id = pg_temp.fx('b:1a')), '80000');
  PERFORM pg_temp.expect('trip boat b:s1 owner pay and captain cost',
    (SELECT owner_pay_cents || ' / ' || captain_cost_cents FROM trip_boat WHERE id = pg_temp.fx('b:s1')), '60000 / 15000');

  -- Refund credits (rule 9.1): what each refund lowered the price by.
  FOR r IN SELECT * FROM (VALUES
    ('md5:refund:re_fx_1', 15000, 15000),                                   -- 1. split across both rows
    ('md5:refund:legacy:' || pg_temp.fx('pay:r1'), 30000, 30000),           -- 4. synthesized
    ('md5:refund:' || pg_temp.fx('ref:r2a'), 5000, 5000),                   -- 5. found by its intent
    ('md5:refund:' || pg_temp.fx('ref:r2b'), 2000, 2000),                   -- 5. inferred
    ('md5:refund:' || pg_temp.fx('ref:r3'), 20000, 0),                      -- 6. money paid twice
    ('md5:refund:' || pg_temp.fx('ref:r4'), 8000, 3000),                    -- 6. straddles the overpayment
    ('md5:refund:' || pg_temp.fx('ref:rf'), 20000, 20000)
  ) v(ref, amount, credit) LOOP
    PERFORM pg_temp.expect('refund ' || r.ref || ' amount',
      (SELECT amount_cents::text FROM refund WHERE id = pg_temp.ref(r.ref)), r.amount::text);
    PERFORM pg_temp.expect('refund ' || r.ref || ' credit',
      (SELECT coalesce(-sum(amount_cents), 0)::text FROM trip_line WHERE refund_id = pg_temp.ref(r.ref) AND kind = 'REFUND_CREDIT'),
      r.credit::text);
  END LOOP;

  -- Payments (§8.9): by a legacy row, the payment it went into.
  FOR r IN SELECT * FROM (VALUES
    ('pay:1a', 'SUCCEEDED', 'CARD', 254776),
    ('pay:1b', 'SUCCEEDED', 'CARD', 254776),
    ('pay:15a', 'SUCCEEDED', 'CARD', 81112),
    ('pay:d1', 'SUCCEEDED', 'CARD', 60000),                -- CHARGEBACK
    ('pay:r1', 'SUCCEEDED', 'CARD', 30000),                -- REFUNDED
    ('pay:r3a', 'SUCCEEDED', 'ZELLE', 20000),
    ('pay:r3b', 'SUCCEEDED', 'ZELLE', 20000),
    ('pay:r4a', 'SUCCEEDED', 'WIRE', 20000),
    ('pay:r4b', 'SUCCEEDED', 'CASH', 5000),
    ('pay:s1', 'SUCCEEDED', 'ZELLE', 100000),
    ('pay:m2', 'SUCCEEDED', 'MARKETPLACE', 80000),
    ('pay:m3', 'SUCCEEDED', 'MARKETPLACE', 51995),
    ('pay:f1', 'SUCCEEDED', 'CHECK', 40000),
    ('pay:p1', 'PROCESSING', 'BANK_DEBIT', 39516),
    ('pay:p5', 'PROCESSING', 'BANK_DEBIT', 20000),
    ('pay:h1', 'PROCESSING', 'BANK_DEBIT', 10000),
    ('pay:p2:today', 'PENDING', NULL, 31197),
    ('pay:p2:old', 'PENDING', NULL, 10000),
    ('pay:h2', 'PENDING', NULL, 25000),
    ('pay:p3', 'SUCCEEDED', 'CASH', 3000),
    ('pay:p3:link', 'CANCELLED', NULL, 7000),              -- a Payment Link row
    ('pay:q2', 'FAILED', NULL, 46796)
  ) v(k, state, method, amount) LOOP
    PERFORM pg_temp.expect('payment of ' || r.k,
      (SELECT p.state || ' ' || coalesce(p.method, '-') || ' ' || p.amount_cents
       FROM rebuild_payment_map m JOIN payment p ON p.id = m.payment_id WHERE m.legacy_id = pg_temp.fx(r.k)),
      r.state || ' ' || coalesce(r.method, '-') || ' ' || r.amount);
  END LOOP;
  PERFORM pg_temp.expect('pay:1b merged into pay:1a''s payment',
    (SELECT count(DISTINCT payment_id)::text FROM rebuild_payment_map WHERE legacy_id IN (pg_temp.fx('pay:1a'), pg_temp.fx('pay:1b'))), '1');

  -- Paid before the app tracked payments (18): the fill, or none.
  FOR r IN SELECT * FROM (VALUES
    ('b:c1', 'SUCCEEDED OTHER 70000'),
    ('b:s2', 'SUCCEEDED OTHER 90000'),
    ('b:h1', 'SUCCEEDED OTHER 20000'),   -- 30000 less the 10000 clearing
    ('b:h2', 'SUCCEEDED OTHER 25000'),   -- a checkout left open doesn't count
    ('b:c2', NULL),                      -- ended after the cutoff
    ('b:d3', NULL)                       -- paid in full; the lost dispute stays a balance
  ) v(k, fill) LOOP
    PERFORM pg_temp.expect('history payment of ' || r.k,
      (SELECT state || ' ' || method || ' ' || amount_cents FROM payment WHERE id = md5('payment:outside:' || pg_temp.fx(r.k))::uuid),
      r.fill);
  END LOOP;

  -- Disputes (§8.9).
  FOR r IN SELECT * FROM (VALUES
    ('md5:dispute:dp_fx_open', 'OPEN', 'pay:d1'),
    ('md5:dispute:dp_fx_won', 'WON', 'pay:d2'),
    ('md5:dispute:dp_fx_lost', 'LOST', 'pay:d3'),
    ('md5:dispute:legacy:' || pg_temp.fx('pay:d4'), 'OPEN', 'pay:d4')
  ) v(ref, status, pay) LOOP
    PERFORM pg_temp.expect('dispute ' || r.ref,
      (SELECT d.status || ' on ' || d.payment_id FROM dispute d WHERE d.id = pg_temp.ref(r.ref)),
      r.status || ' on ' || (SELECT payment_id FROM rebuild_payment_map WHERE legacy_id = pg_temp.fx(r.pay)));
  END LOOP;

  -- Commissions (§8.10): one per trip and agent; none from an inquiry's sheet row.
  FOR r IN SELECT * FROM (VALUES
    ('group:1', 'agent a', 'OWED 5000'),
    ('group:1', 'agent b', 'OWED 3000'),
    ('b:s1', 'fixture agent', 'PAID 10000'),
    ('b:s2', 'fixture agent', 'PAID 9000')
  ) v(k, code, want) LOOP
    PERFORM pg_temp.expect('commission ' || r.k || ' ' || r.code,
      (SELECT status || ' ' || amount_cents FROM commission
       WHERE id = md5('commission:' || pg_temp.fx(r.k) || ':' || md5('broker:agent:' || r.code)::uuid)::uuid),
      r.want);
  END LOOP;
  PERFORM pg_temp.expect('commissions on fixture trips',
    (SELECT count(*)::text FROM commission c JOIN trip t ON t.id = c.trip_id WHERE t.id::text LIKE 'f1f7%'), '4');

  -- Calendar (§8.12): per trip boat, its busy kind and how long past the end it holds.
  FOR r IN SELECT * FROM (VALUES
    ('b:1a', 'TRIP', '30 minutes'),
    ('b:1b', 'TRIP', '30 minutes'),
    ('b:15a', 'TRIP', '30 minutes'),
    ('b:15b', NULL, NULL),                          -- removed from the trip
    ('b:f1', 'TRIP', '30 minutes'),
    ('b:t10a', 'TRIP', '15 minutes'),               -- 10. fitted to the next start
    ('b:t10b', 'TRIP', '30 minutes'),
    ('b:rf', 'TRIP', '30 minutes'),
    ('b:3a', 'TRIP', '30 minutes'),
    ('b:3b', 'TRIP', '30 minutes'),
    ('b:p1', 'PAYMENT_CLEARING', '30 minutes'),
    ('b:p5', NULL, NULL),                           -- clashed with T10a
    ('b:q1', 'QUOTE_HOLD', '30 minutes'),           -- 24. published an hour ago
    ('b:q2', NULL, NULL),                           -- 24. published 3 days ago
    ('b:p2', NULL, NULL),
    ('b:p3', NULL, NULL),                           -- never published
    ('b:8a', NULL, NULL),
    ('b:9a', NULL, NULL),
    ('b:d1', NULL, NULL)                            -- in the past
  ) v(k, kind, held_after_end) LOOP
    PERFORM pg_temp.expect('busy time of ' || r.k,
      (SELECT string_agg(kind || ' +' || (busy_until - ends_at), ', ') FROM busy_time WHERE trip_boat_id = pg_temp.fx(r.k)),
      r.kind || ' +' || r.held_after_end::interval);
  END LOOP;
  PERFORM pg_temp.expect('quote hold of b:q1 expires after quote_hold_hours',
    (SELECT (bt.expires_at = b.published_at + make_interval(hours => s.quote_hold_hours))::text
     FROM busy_time bt JOIN booking b ON b.id = bt.trip_boat_id JOIN app_setting s ON s.id = 1
     WHERE bt.trip_boat_id = pg_temp.fx('b:q1')), 'true');
  FOR r IN SELECT * FROM (VALUES
    ('block:over', NULL),                           -- 21. over T10a: skipped
    ('block:recurring', 'BLOCK ADMIN_BLOCK: Fleet day'),
    ('block:owner', 'OWNER_USE Owner''s family'),
    ('block:past', NULL),
    ('block:empty', NULL)                           -- ends as it starts: skipped
  ) v(k, want) LOOP
    PERFORM pg_temp.expect('busy time of ' || r.k,
      (SELECT kind || ' ' || note FROM busy_time WHERE id = md5('busy:block:' || pg_temp.fx(r.k))::uuid), r.want);
  END LOOP;

  -- Customers (§8.3).
  FOR r IN SELECT * FROM (VALUES
    ('inquiry', 'b:ph1', 'md5:customer:phone:13055550142'),     -- 23. E.164 digits
    ('inquiry', 'b:ph2', 'md5:customer:phone:13055550142'),     -- the same number, spelled another way
    ('inquiry', 'b:m1b', 'md5:customer:phone:17865550199'),
    ('trip', 'b:c1', 'md5:customer:email:dup.guest@example.com'),
    ('trip', 'b:bk1', 'md5:customer:email:fixture.booker@example.com')
  ) v(tbl, k, ref) LOOP
    PERFORM pg_temp.expect(r.tbl || ' ' || r.k || ' customer',
      CASE r.tbl WHEN 'trip' THEN (SELECT customer_id::text FROM trip WHERE id = pg_temp.fx(r.k))
                 ELSE (SELECT customer_id::text FROM inquiry WHERE id = pg_temp.fx(r.k)) END,
      pg_temp.ref(r.ref)::text);
  END LOOP;
  PERFORM pg_temp.expect('dup.guest customer account',
    (SELECT user_id::text FROM customer WHERE id = pg_temp.ref('md5:customer:email:dup.guest@example.com')),
    pg_temp.fx('user:dup-verified')::text);

  -- Inquiries (§8.6) and their links (§8.13).
  FOR r IN SELECT * FROM (VALUES
    ('b:m1', 'NEW BOATSETTER'),
    ('b:m1b', 'REPLIED GETMYBOAT'),
    ('b:9b', 'CLOSED WEBSITE WENT_ELSEWHERE'),
    ('b:9c', 'CLOSED WEBSITE NO_ANSWER'),
    ('b:9d', 'CLOSED WEBSITE PRICE'),
    ('b:ph1', 'NEW PHONE')
  ) v(k, want) LOOP
    PERFORM pg_temp.expect('inquiry ' || r.k,
      (SELECT concat_ws(' ', status, channel, close_reason) FROM inquiry WHERE id = pg_temp.fx(r.k)), r.want);
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
    ('group:1', true), ('b:9a', true), ('b:s1', true), ('b:t10b', true), ('b:p1', true), ('b:q1', true), ('b:m2', true),
    ('b:m3', true), ('b:8a', false), ('b:p2', false), ('b:d1', false)
  ) v(k, converted) LOOP
    PERFORM pg_temp.expect('trip ' || r.k || ' converted inquiry',
      (SELECT coalesce(i.status, 'none') FROM trip t LEFT JOIN inquiry i ON i.id = t.inquiry_id
       WHERE t.id = pg_temp.fx(r.k) AND t.inquiry_id IS NOT DISTINCT FROM
         CASE WHEN r.converted THEN md5('inquiry:converted:' || pg_temp.fx(r.k))::uuid END),
      CASE WHEN r.converted THEN 'CONVERTED' ELSE 'none' END);
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
    ('mail:m1', pg_temp.fx('b:m1')),
    ('mail:9a', md5('inquiry:converted:' || pg_temp.fx('b:9a'))::uuid),
    ('mail:8a', NULL)                                -- a boat request has no inquiry
  ) v(k, inquiry_id) LOOP
    PERFORM pg_temp.expect('inbound email ' || r.k,
      (SELECT inquiry_id::text FROM inbound_email WHERE id = pg_temp.fx(r.k)), r.inquiry_id::text);
  END LOOP;
  PERFORM pg_temp.expect('review of b:c1', (SELECT trip_id::text FROM review WHERE id = pg_temp.fx('review:c1')),
    pg_temp.fx('b:c1')::text);

  -- The log (§10): what must be there, and what mustn't.
  FOR r IN SELECT * FROM (VALUES
    ('turnaround_shortened', 'trip_boat', 'fx:b:t10a', true),
    ('turnaround_shortened', 'trip_boat', 'fx:b:t10b', false),
    ('block_skipped', 'boat_blocking', 'fx:block:over', true),
    ('block_skipped', 'boat_blocking', 'fx:block:empty', true),
    ('block_skipped', 'boat_blocking', 'fx:block:owner', false),
    ('clearing_hold_skipped', 'trip_boat', 'fx:b:p5', true),
    ('clearing_hold_skipped', 'trip_boat', 'fx:b:p1', false),
    ('quote_hold_skipped', 'trip_boat', 'fx:b:q1', false),
    ('paid_not_reserved', 'trip', 'fx:b:p3', true),
    ('paid_not_reserved', 'trip', 'fx:b:p4', true),
    ('paid_not_reserved', 'trip', 'fx:b:p5', true),
    ('paid_not_reserved', 'trip', 'fx:b:p1', false),
    ('pay_later_migrated', 'trip', 'fx:b:t10b', true),
    ('pay_later_migrated', 'trip', 'fx:b:rf', true),
    ('pay_later_migrated', 'trip', 'fx:b:t10a', false),
    ('pay_later_migrated', 'trip', 'fx:group:mixed', false),
    ('fee_waived_migrated', 'trip', 'fx:b:s1', true),
    ('fee_waived_migrated', 'trip', 'fx:group:1', false),
    ('marketplace_fee_zeroed', 'trip', 'fx:b:m3', true),
    ('marketplace_fee_zeroed', 'trip', 'fx:b:m2', false),
    ('history_payment_added', 'trip', 'fx:b:c1', true),
    ('history_payment_added', 'trip', 'fx:b:s2', true),
    ('history_payment_added', 'trip', 'fx:b:h1', true),
    ('history_payment_added', 'trip', 'fx:b:c2', false),
    ('history_payment_added', 'trip', 'fx:b:h2', true),
    ('history_fill_open_payment', 'trip', 'fx:b:h1', true),
    ('history_fill_open_payment', 'trip', 'fx:b:h2', true),
    ('history_fill_open_payment', 'trip', 'fx:b:c1', false),
    ('lost_dispute_balance', 'trip', 'fx:b:d3', true),
    ('future_completed', 'booking', 'fx:b:f1', true),
    ('mixed_member_statuses', 'trip', 'fx:group:mixed', true),
    ('multiple_customers_in_trip', 'trip', 'fx:group:mixed', true),
    ('multiple_agents', 'trip', 'fx:group:1', true),
    ('gmv_only', 'booking', 'fx:b:s2', true),
    ('gmv_override_ignored', 'booking', 'fx:b:s1', true),
    ('ops_paid_mismatch', 'booking', 'fx:b:s1', true),
    ('ops_sent_to_owner_mismatch', 'booking', 'fx:b:s2', true),
    ('ops_sent_to_owner_mismatch', 'booking', 'fx:b:s1', false),
    ('inquiry_data_dropped', 'booking', 'fx:b:m1', true),
    ('payment_link_row', 'legacy_payment', 'fx:pay:p3:link', true),
    ('open_checkout_migrated', 'payment', 'fx:pay:p2:today', true),
    ('open_checkout_migrated', 'payment', 'fx:pay:p2:old', false),
    ('inbound_email_unlinked', 'inbound_email', 'fx:mail:8a', true),
    ('duplicate_user_email', 'user', 'fx:user:dup-booker', true),
    ('relay_customer', 'booking', 'fx:b:m1', true),
    ('relay_customer', 'booking', 'fx:b:m2', true),
    ('relay_customer', 'booking', 'fx:b:m1b', false),
    ('refund_synthesized', 'refund', 'md5:refund:legacy:' || pg_temp.fx('pay:r1'), true),
    ('refund_payment_inferred', 'refund', 'md5:refund:' || pg_temp.fx('ref:r2b'), true),
    ('refund_payment_inferred', 'refund', 'md5:refund:' || pg_temp.fx('ref:r2a'), false),
    ('dispute_legacy_id', 'dispute', 'md5:dispute:legacy:' || pg_temp.fx('pay:d4'), true),
    ('dispute_payment_guessed', 'dispute', 'md5:dispute:dp_fx_won', true),
    ('dispute_payment_guessed', 'dispute', 'md5:dispute:dp_fx_open', false),
    ('stripe_customer_collision', 'customer', 'md5:customer:email:dispute.open@example.com', true),
    ('recurring_block', 'boat_blocking', 'fx:block:recurring', true),
    ('rate_no_owner_net', 'boat_rate', 'fx:tier:main:8', true),
    ('rate_no_owner_net', 'boat_rate', 'fx:tier:house:4', false),
    ('boat_deactivated_no_region', 'boat', 'fx:boat:venetian', true),
    ('boat_deactivated_no_region', 'boat', 'fx:boat:north', true),
    ('boat_deactivated_no_region', 'boat', 'fx:boat:main', false),
    ('payout_paid_at_filled', 'owner_payout', 'fx:payout:zelle', true),
    ('contact_skipped', 'marketing_contact', 'fx:contact:relay', true)
  ) v(kind, ref_table, ref, present) LOOP
    PERFORM pg_temp.expect(format('log %s on %s %s', r.kind, r.ref_table, r.ref),
      (SELECT (count(*) > 0)::text FROM rebuild_log
       WHERE kind = r.kind AND ref_table = r.ref_table AND ref_id = pg_temp.ref(r.ref)::text),
      r.present::text);
  END LOOP;
  PERFORM pg_temp.expect('log block_skipped on block:empty reason',
    (SELECT detail->>'reason' FROM rebuild_log WHERE kind = 'block_skipped' AND ref_id = pg_temp.fx('block:empty')::text),
    'empty range');
  PERFORM pg_temp.expect('log paid_not_reserved on b:p5 clearing',
    (SELECT detail->>'clearing' FROM rebuild_log WHERE kind = 'paid_not_reserved' AND ref_id = pg_temp.fx('b:p5')::text), 'true');
END
$expect$;
