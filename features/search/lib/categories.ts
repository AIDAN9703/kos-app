import type { boatCategoryEnum } from "@/database/schema/enums/boat.enums";

export type BoatCategory = (typeof boatCategoryEnum.enumValues)[number];

/** A boat type as the search names it, on the filter and on its chip. */
export const CATEGORY_LABELS: Record<BoatCategory, string> = {
  YACHT: "Yachts",
  SAILBOAT: "Sailboats",
  PONTOON: "Pontoon boats",
  FISHING: "Fishing boats",
  SPEEDBOAT: "Speedboats",
  HOUSEBOAT: "Houseboats",
  JET_SKI: "Jet skis",
  OTHER: "Other",
};

/** A boat type and how many live boats have it, for the filter. */
export interface CategoryOption {
  category: BoatCategory;
  count: number;
  label: string;
}
