import { createParser } from "nuqs/server";
import { regionIdSchema } from "@/shared/lib/validation/common";

/**
 * `?region=miami` in a list's address (client-safe). Its shape only: regions are rows, so one that
 * isn't there finds nothing, and the picker shows its id until another is chosen.
 */
export const parseAsRegionId = createParser({
  parse: (value) => regionIdSchema.safeParse(value).data ?? null,
  serialize: (value: string) => value,
});
