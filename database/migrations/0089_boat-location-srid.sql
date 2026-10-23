-- boat.location gets the SRID the TS schema and every write already use (SCHEMA §6). 0000 made
-- it geometry(point), which is SRID 0 and takes a point of any SRID. The app writes each pin
-- with ST_SetSRID(..., 4326), so the points are 4326 already and only the column's type moves.
-- The gist index boat_spatial_idx is rebuilt with the column.
--
-- First it refuses if a boat has a point in another SRID: setting 4326 on it would read its
-- coordinates as longitude and latitude instead of converting them. A point with no SRID (0)
-- is taken as 4326, as the app wrote it, so it refuses too if a point's coordinates can't be
-- longitude and latitude (x outside ±180, y outside ±90), as metres from an old import would.
DO $$
DECLARE
  other text[];
BEGIN
  SELECT array_agg(b.id::text || ' (SRID ' || ST_SRID(b.location) || ', ' || ST_AsText(b.location) || ')'
    ORDER BY b.id) INTO other
  FROM boat b
  WHERE b.location IS NOT NULL
    AND (ST_SRID(b.location) NOT IN (0, 4326) OR abs(ST_X(b.location)) > 180 OR abs(ST_Y(b.location)) > 90);
  IF other IS NOT NULL THEN
    RAISE EXCEPTION '0089: % boat(s) have a location in an SRID other than 4326, or outside longitude/latitude: %',
      cardinality(other), array_to_string(other[1:20], ', ')
      USING HINT = 'Transform each point to 4326 (ST_Transform), or fix or clear it, then run 0089 again.';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "boat" ALTER COLUMN "location" TYPE geometry(Point,4326) USING ST_SetSRID("location", 4326);
