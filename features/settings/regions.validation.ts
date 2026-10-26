import { z } from "zod";
import { REGION_IDS } from "@/shared/domain/values";

/** Settings > Regions: one region's On/Off switch. */
export const setRegionActiveSchema = z.object({
  regionId: z.enum(REGION_IDS),
  active: z.boolean(),
});
