-- kos:tx-group rebuild
-- The old payment and payout tables step aside, so the new tables can take their names.
-- Index and PK/unique names are global to the schema, so every name on them gets a legacy_ prefix.
ALTER TABLE "payment" RENAME TO "legacy_payment";
--> statement-breakpoint
ALTER TABLE "owner_payout" RENAME TO "legacy_owner_payout";
--> statement-breakpoint
DO $rename$
DECLARE t text; r record;
BEGIN
  FOREACH t IN ARRAY ARRAY['legacy_payment', 'legacy_owner_payout'] LOOP
    FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = t::regclass AND conname NOT LIKE 'legacy\_%' LOOP
      IF length('legacy_' || r.conname) > 63 THEN RAISE EXCEPTION 'name too long: legacy_%', r.conname; END IF;
      EXECUTE format('ALTER TABLE %I RENAME CONSTRAINT %I TO %I', t, r.conname, 'legacy_' || r.conname);  -- PK/unique rename their index
    END LOOP;
    FOR r IN SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
             WHERE i.indrelid = t::regclass AND c.relname NOT LIKE 'legacy\_%'
               AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid) LOOP
      IF length('legacy_' || r.relname) > 63 THEN RAISE EXCEPTION 'name too long: legacy_%', r.relname; END IF;
      EXECUTE format('ALTER INDEX %I RENAME TO %I', r.relname, 'legacy_' || r.relname);
    END LOOP;
  END LOOP;
END $rename$;
