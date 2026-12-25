import { z } from "zod";
import { BOOKING_SOURCES } from "@/shared/domain/values";
import { regionIdSchema } from "@/shared/lib/validation/common";
import { LANES } from "./domain/lanes";
import { WAITING_ON } from "./domain/next-move";

/** What getPipeline accepts: the list's URL state, already read by the page. */
export const pipelineQuerySchema = z.object({
  lane: z.enum(LANES).nullish(),
  // A longer search is cut rather than failing the page.
  search: z
    .string()
    .default("")
    .transform((s) => s.trim().slice(0, 200)),
  scope: z.enum(["mine", "unassigned"]).nullish(),
  waiting: z.enum(WAITING_ON).nullish(),
  // A mangled id is ignored rather than failing the page.
  staff: z
    .string()
    .nullish()
    .transform((s) => (s && z.string().guid().safeParse(s).success ? s : null)),
  region: regionIdSchema.nullish(),
  source: z.enum(BOOKING_SOURCES).nullish(),
  boat: z
    .string()
    .nullish()
    .transform((s) => (s && z.string().guid().safeParse(s).success ? s : null)),
  owner: z
    .string()
    .nullish()
    .transform((s) => (s && z.string().guid().safeParse(s).success ? s : null)),
  time: z.enum(["upcoming", "past"]).nullish(),
  page: z.coerce.number().int().catch(1).transform((n) => Math.max(1, n)),
  limit: z.coerce
    .number()
    .int()
    .catch(25)
    .transform((n) => Math.min(100, Math.max(1, n))),
});

export type PipelineQuery = z.output<typeof pipelineQuerySchema>;
