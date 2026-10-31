import { z } from "zod";
import { REGION_IDS } from "@/shared/domain/values";

/** A query string value left empty (`?region=`) counts as not given. */
const blankToUndefined = (value: unknown) => (value === "" || value === null ? undefined : value);

/** GET /api/v1/boats: `?region=miami&guests=8&page=2&pageSize=20`. */
export const liveBoatsQuerySchema = z.object({
  region: z.preprocess(
    blankToUndefined,
    z
      .enum(REGION_IDS, {
        errorMap: () => ({ message: `Pick a region: ${REGION_IDS.join(", ")}.` }),
      })
      .optional()
  ),
  guests: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ invalid_type_error: "Guests has to be a number." })
      .int("Guests has to be a whole number.")
      .min(1, "Guests has to be at least 1.")
      .max(500, "Guests has to be 500 or fewer.")
      .optional()
  ),
  page: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ invalid_type_error: "Page has to be a number." })
      .int()
      .min(1, "Pages start at 1.")
      .default(1)
  ),
  pageSize: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ invalid_type_error: "Page size has to be a number." })
      .int()
      .min(1, "Page size has to be at least 1.")
      .max(50, "Ask for 50 boats a page at most.")
      .default(20)
  ),
});

export type LiveBoatsQuery = z.infer<typeof liveBoatsQuerySchema>;
