-- A future COMPLETED booking that overlaps a future BOOKED one on the same boat (SCHEMA §11).
-- 0056's constraint covers BOOKED only, so the old schema allows it; the rebuild must RAISE
-- on it ("R12 true overlaps"), since both become booked trips on one boat at once.
-- Like rebuild-fixtures.sql it runs only on a throwaway branch from redesign-base, before
-- the rebuild group, and needs nothing else: npm run db:rehearse -- --overlap

CREATE FUNCTION pg_temp.fx(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$f$ SELECT ('f1f7' || substr(md5('fixture:' || k), 5))::uuid $f$;

INSERT INTO boat (id, name, category, capacity, length_ft, features, active, owner_account_id, location, location_label,
  timezone, turnaround_minutes) VALUES
  (pg_temp.fx('boat:overlap'), 'Fixture Overlap', 'YACHT', 10, 40, '{}', true, (SELECT id FROM owner_account WHERE is_house),
   ST_SetSRID(ST_MakePoint(-80.19, 25.77), 4326), 'Miami Beach Marina', 'America/New_York', 30);

INSERT INTO booking (id, booking_type, booking_status, source, boat_id, customer_name, customer_email, start_datetime,
  end_datetime, number_of_passengers, created_at, updated_at) VALUES
  (pg_temp.fx('b:overlap:booked'), 'BOAT_REQUEST', 'BOOKED', 'BOAT_PAGE', pg_temp.fx('boat:overlap'), 'Olive Booked',
   'overlap.booked@example.com', date_trunc('day', now()) + interval '80 days 10 hours',
   date_trunc('day', now()) + interval '80 days 14 hours', 4, now() - interval '3 days', now() - interval '3 days'),
  (pg_temp.fx('b:overlap:completed'), 'BOAT_REQUEST', 'COMPLETED', 'BOAT_PAGE', pg_temp.fx('boat:overlap'), 'Oscar Completed',
   'overlap.completed@example.com', date_trunc('day', now()) + interval '80 days 12 hours',
   date_trunc('day', now()) + interval '80 days 16 hours', 4, now() - interval '2 days', now() - interval '2 days');
