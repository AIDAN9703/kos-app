import { z } from "zod";

/** The captain picker's question: who can captain this trip boat? */
export const captainChoicesSchema = z.object({
  tripBoatId: z.string().guid("That id isn't valid."),
});
