import * as z from "zod";
import { addOnCategoryEnum } from "@/database/schema";

/** Catalog add-on base fields. Prices are stored in USD cents. */
const addOnBaseSchema = z.object({
  name: z.string().min(1, "Name is required"),
  description: z.string().optional().nullable(),
  category: z.enum(addOnCategoryEnum.enumValues).default("OTHER"),
  defaultPriceCents: z.number().int().min(0).optional().nullable(),
  /** What it usually costs KOS (cents); copied onto the trip line. */
  defaultCostCents: z.number().int().min(0).optional().nullable(),
  /** Who KOS buys it from. */
  vendor: z.string().trim().max(120, "Keep the vendor under 120 characters").optional().nullable(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  imageUrl: z.string().url("Must be a valid URL").optional().nullable().or(z.literal("")),
});

export const createAddOnSchema = addOnBaseSchema;
/**
 * A patch: a field left out keeps its value. The defaults are for a new
 * add-on only, so they come off here (zod 4 would fill them in otherwise and
 * every edit would reset the category, the active flag and the order).
 */
export const updateAddOnSchema = addOnBaseSchema
  .extend({
    category: addOnBaseSchema.shape.category.unwrap(),
    isActive: addOnBaseSchema.shape.isActive.unwrap(),
    sortOrder: addOnBaseSchema.shape.sortOrder.unwrap(),
  })
  .partial();

/** Catalog list filters. */
export interface AddOnFilterInput {
  search?: string;
  category?: (typeof addOnCategoryEnum.enumValues)[number];
  active?: boolean;
  page?: number;
  limit?: number;
}

export type CreateAddOnInput = z.infer<typeof createAddOnSchema>;
export type UpdateAddOnInput = z.infer<typeof updateAddOnSchema>;
