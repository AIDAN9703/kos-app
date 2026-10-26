-- Two data fixes from PORTALS 12.5, no schema. Each finds its row by what doesn't change from
-- one database to the next (the house flag, the region code), and each is safe to run again.
--
-- The house account becomes KOS fleet: the record for KOS's own boats, and for now for every
-- boat whose owner isn't set up yet. "KOS Yachts" stays the brand guests see. Only the house
-- row changes (owner_account_one_house_idx allows one); no other owner is touched.
UPDATE "owner_account" SET "name" = 'KOS fleet', "updated_at" = now()
WHERE "is_house" AND "name" <> 'KOS fleet';
--> statement-breakpoint
-- Greece is hidden: 0086 put it in the region list, but KOS runs no boats there. Only while no
-- boat is in it, live or not, so a database with a boat there keeps it as it is. Trips and
-- inquiries keep their region either way: is_active only takes it out of the region lists the
-- data layer reads (the dashboard's regions, the statement run's time zones).
UPDATE "region" SET "is_active" = false
WHERE "id" = 'greece' AND "is_active"
  AND NOT EXISTS (SELECT 1 FROM "boat" b WHERE b."region_id" = 'greece');
