import "server-only";

import { and, asc, count, eq, ilike, or } from "drizzle-orm";

import { db } from "@/database/client";
import { addOns } from "@/database/schema";
import { resolveAdminListPagination } from "@/shared/admin/list-pagination";
import type {
  AddOnFilterInput,
  CreateAddOnInput,
  UpdateAddOnInput,
} from "@/features/add-ons/add-on.validation";
import type {
  AddOn,
  AddOnListItem,
  PaginatedAddOnsResponse,
} from "@/features/add-ons/add-on.types";

function normalizeImageUrl(url?: string | null): string | null {
  const trimmed = url?.trim();
  return trimmed ? trimmed : null;
}

function normalizeText(text?: string | null): string | null {
  return text?.trim() || null;
}

export const addOnService = {
  async getAllAddOns(
    filters?: AddOnFilterInput
  ): Promise<Omit<PaginatedAddOnsResponse, "canEditCosts" | "canEditPrices" | "canDelete">> {
    const { page, limit, offset } = resolveAdminListPagination(filters);

    const where = [];
    if (filters?.search) {
      where.push(
        or(
          ilike(addOns.name, `%${filters.search}%`),
          ilike(addOns.description ?? "", `%${filters.search}%`)
        )
      );
    }
    if (filters?.category) where.push(eq(addOns.category, filters.category));
    if (filters?.active !== undefined) where.push(eq(addOns.isActive, filters.active));
    const whereClause = where.length > 0 ? and(...where) : undefined;

    const [rows, [{ value: totalCount }]] = await Promise.all([
      db
        .select({
          id: addOns.id,
          name: addOns.name,
          description: addOns.description,
          category: addOns.category,
          defaultPriceCents: addOns.defaultPriceCents,
          defaultCostCents: addOns.defaultCostCents,
          vendor: addOns.vendor,
          isActive: addOns.isActive,
          sortOrder: addOns.sortOrder,
          imageUrl: addOns.imageUrl,
        })
        .from(addOns)
        .where(whereClause)
        .orderBy(asc(addOns.sortOrder), asc(addOns.name))
        .limit(limit)
        .offset(offset),
      db.select({ value: count() }).from(addOns).where(whereClause),
    ]);

    return {
      addOns: rows,
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    };
  },

  /** All active catalog add-ons, for the per-boat editor and checkout. */
  async getActiveAddOns(): Promise<AddOnListItem[]> {
    const rows = await db
      .select({
        id: addOns.id,
        name: addOns.name,
        description: addOns.description,
        category: addOns.category,
        defaultPriceCents: addOns.defaultPriceCents,
        defaultCostCents: addOns.defaultCostCents,
        vendor: addOns.vendor,
        isActive: addOns.isActive,
        sortOrder: addOns.sortOrder,
        imageUrl: addOns.imageUrl,
      })
      .from(addOns)
      .where(eq(addOns.isActive, true))
      .orderBy(asc(addOns.sortOrder), asc(addOns.name));
    return rows;
  },

  async createAddOn(input: CreateAddOnInput): Promise<AddOn> {
    const [row] = await db
      .insert(addOns)
      .values({
        name: input.name,
        description: input.description ?? null,
        category: input.category,
        defaultPriceCents: input.defaultPriceCents ?? null,
        defaultCostCents: input.defaultCostCents ?? null,
        vendor: normalizeText(input.vendor),
        isActive: input.isActive,
        sortOrder: input.sortOrder,
        imageUrl: normalizeImageUrl(input.imageUrl),
      })
      .returning();
    return row;
  },

  async updateAddOn(id: string, input: UpdateAddOnInput): Promise<AddOn> {
    const [row] = await db
      .update(addOns)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description ?? null } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.defaultPriceCents !== undefined
          ? { defaultPriceCents: input.defaultPriceCents ?? null }
          : {}),
        ...(input.defaultCostCents !== undefined
          ? { defaultCostCents: input.defaultCostCents ?? null }
          : {}),
        ...(input.vendor !== undefined ? { vendor: normalizeText(input.vendor) } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: normalizeImageUrl(input.imageUrl) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(addOns.id, id))
      .returning();
    return row;
  },

  async deleteAddOn(id: string): Promise<void> {
    await db.delete(addOns).where(eq(addOns.id, id));
  },
};
