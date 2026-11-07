import * as z from "zod";

/** The two jobs staff give someone on a trip: the captain, or one of the crew. */
export const JOBS = ["captain", "crew"] as const;
export type Job = (typeof JOBS)[number];

/** ⋯ Stop being a captain / Stop being crew: whose job, and which. */
export const endJobSchema = z.object({
  userId: z.string().uuid("That isn't a person."),
  job: z.enum(JOBS, { errorMap: () => ({ message: "Pick captain or crew." }) }),
});
