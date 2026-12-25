import { z } from "zod";
import { regionIdSchema } from "@/shared/lib/validation/common";

/** Settings > Regions: one region's On/Off switch. */
export const setRegionActiveSchema = z.object({
  regionId: regionIdSchema,
  active: z.boolean(),
});

/** A place's zone ("America/New_York"), never a bare offset: those don't follow daylight saving. */
export function isTimezone(value: string): boolean {
  if (!/^[A-Za-z]+(\/[A-Za-z0-9_+-]+)+$/.test(value) || value.startsWith("Etc/")) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const month = z.number().int().min(1).max(12).nullable();

/** Settings > Regions: a new region (no id), or a change to one. */
export const saveRegionSchema = z
  .object({
    regionId: regionIdSchema.nullable(),
    name: z.string().trim().min(2, "Enter a name").max(60, "60 characters at most"),
    timezone: z.string().refine(isTimezone, "Pick a time zone"),
    seasonFrom: month,
    seasonTo: month,
  })
  .refine((v) => (v.seasonFrom === null) === (v.seasonTo === null), {
    message: "Pick both months",
    path: ["seasonTo"],
  });
