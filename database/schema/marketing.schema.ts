import { pgSchema } from "drizzle-orm/pg-core";

/**
 * Marketing's own Postgres schema: the offers (0108) and the social posts (0110). Everything else is in `public`.
 * It has to stay exported from ./index: without it drizzle-kit writes no CREATE SCHEMA.
 */
export const marketingSchema = pgSchema("marketing");
