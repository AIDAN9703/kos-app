import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { db, type Tx } from "@/database/client";
import {
  addOns,
  boatAddOns,
  boatMakes,
  boatModels,
  boatRates,
  boats,
  ownerAccounts,
  regions,
} from "@/database/schema";
import { type ResolvedBoatAddOn } from "@/features/add-ons/add-on.types";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { makeOrModelLike, resolveMakeAndModel } from "@/features/boat-catalog/boat-catalog.service";
import {
  PUBLIC_BOAT_FIELDS,
  type BoatCard,
  type BoatDetail,
  type BoatForAdminSelect,
  type BoatLocation,
  type MarketingBoat,
  type PaginatedBoatsResponse,
  type PublicBoat,
  type PublicBoatAddOn,
} from "@/features/boats/boat.types";
import {
  type BoatAddOnSave,
  type BoatFilterInput,
  type BoatSave,
  type CreateBoatInput,
} from "@/features/boats/boat.validation";
import { placeLabel, type MapPoint } from "@/features/boats/boat-place";
import { rateLength } from "@/features/boats/boat-presentation";
import { getRates } from "@/features/boats/queries/boat-rates.reads";
import type { RegionId } from "@/shared/domain/values";
import { resolveAdminListPagination } from "@/shared/admin/list-pagination";
import { InvalidFields, pgErrorCode, UserFacingError } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import { allInFromCents, type RateFact } from "@/shared/money";
import { DEFAULT_TIMEZONE } from "@/shared/domain/local-time";

/**
 * Boat queries (the kept CRUD style: this service is the boats query layer).
 * Not access-checked: pages, routes and actions go through boat.data.ts,
 * which checks the viewer and picks one of these. Public reads only ever see
 * active boats, public columns and active rates without owner nets.
 *
 * Prices come from boat_rate (integer cents). The "from" price is all-in:
 * the cheapest active rate + the cleaning fee + the service fee on both
 * (rule 4.1, allInFromCents).
 *
 * Booking columns (region, live, Instant Book, passenger limit after
 * creation, markup, cleaning fee, hours, notice, turnaround, insurance) and
 * rates are written by the boats use cases, never here.
 */

const timezoneOf = (tz: string | null) => tz ?? DEFAULT_TIMEZONE;

type PublicBoatColumns = { [K in (typeof PUBLIC_BOAT_FIELDS)[number]]: (typeof boats)[K] };
const publicBoatColumns = Object.fromEntries(
  PUBLIC_BOAT_FIELDS.map((field) => [field, boats[field]])
) as PublicBoatColumns;

const adminSelectColumns = {
  id: boats.id,
  name: boats.name,
  mainImage: boats.mainImage,
  capacity: boats.capacity,
  locationLabel: boats.locationLabel,
  timezone: regions.timezone,
};

const cardColumns = {
  id: boats.id,
  name: boats.name,
  displayTitle: boats.displayTitle,
  mainImage: boats.mainImage,
  galleryImages: boats.galleryImages,
  locationLabel: boats.locationLabel,
  capacity: boats.capacity,
  lengthFt: boats.lengthFt,
  regionId: boats.regionId,
  instantBook: boats.instantBook,
  cleaningFeeCents: boats.cleaningFeeCents,
};

type CardRow = Omit<BoatCard, "fromCents" | "startingHourlyRate"> & {
  cleaningFeeCents: number | null;
};

type ActiveRate = RateFact & { boatId: string; label: string | null };

/**
 * The cheapest active, priced rate's guest price for the boat, in cents (SQL,
 * for filters and sorting). A rate of 0 is no rate (SCHEMA 10), as in allInFromCents.
 */
const cheapestRateSql = sql<
  number | null
>`(select min(${boatRates.guestPriceCents}) from ${boatRates} where ${boatRates.boatId} = ${boats.id} and ${boatRates.isActive} and ${boatRates.guestPriceCents} > 0)`;

/**
 * The all-in "from" price in SQL, as allInFromCents works it out: base =
 * cheapest rate + cleaning fee, plus the service fee on it rounded half up
 * (floor((base × (10000 + bps) + 5000) / 10000) on integers).
 */
export function fromPriceSql(serviceFeeBps: number): SQL<number | null> {
  return sql<
    number | null
  >`((${cheapestRateSql} + coalesce(${boats.cleaningFeeCents}, 0)) * ${10000 + serviceFeeBps} + 5000) / 10000`;
}

class BoatService {
  // ========================================
  // PUBLIC
  // ========================================

  /** An active boat's public columns and clock, or null. */
  async getActiveBoat(id: string): Promise<Omit<PublicBoat, "fromCents" | "boatAddOns"> | null> {
    const [boat] = await db
      .select({
        ...publicBoatColumns,
        regionId: boats.regionId,
        timezone: regions.timezone,
        make: boatMakes.name,
        model: boatModels.name,
        // Where the boat is kept, for the page's map; null when no pin is set.
        latitude: sql<number | null>`ST_Y(${boats.location}::geometry)`.mapWith(Number),
        longitude: sql<number | null>`ST_X(${boats.location}::geometry)`.mapWith(Number),
      })
      .from(boats)
      .leftJoin(regions, eq(regions.id, boats.regionId))
      .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
      .leftJoin(boatModels, eq(boatModels.id, boats.modelId))
      .where(and(eq(boats.id, id), eq(boats.active, true)))
      .limit(1);
    if (!boat) return null;
    return {
      ...boat,
      locationLabel: placeLabel(boat.locationLabel),
      timezone: timezoneOf(boat.timezone),
    };
  }

  /** The boats' active rates in the staff's order; every boat's when no ids are given. Nets included: callers drop them. */
  async getActiveRates(boatIds?: string[]): Promise<ActiveRate[]> {
    if (boatIds?.length === 0) return [];
    return db
      .select({
        boatId: boatRates.boatId,
        id: boatRates.id,
        unit: boatRates.unit,
        quantity: boatRates.quantity,
        guestPriceCents: boatRates.guestPriceCents,
        ownerNetCents: boatRates.ownerNetCents,
        isActive: boatRates.isActive,
        label: boatRates.label,
      })
      .from(boatRates)
      .where(
        and(eq(boatRates.isActive, true), boatIds ? inArray(boatRates.boatId, boatIds) : undefined)
      )
      .orderBy(
        asc(boatRates.boatId),
        asc(boatRates.sortOrder),
        asc(boatRates.unit),
        asc(boatRates.quantity)
      );
  }

  /** The service fee the "from" prices include (the policy's, rule 4.1). */
  async serviceFeeBps(): Promise<number> {
    return (await getPolicy(db)).serviceFeeBps;
  }

  /** The version in the boat's feed links (bumped to retire them); null when there's no such boat. */
  async getFeedTokenVersion(id: string): Promise<number | null> {
    const [row] = await db
      .select({ version: boats.feedTokenVersion })
      .from(boats)
      .where(eq(boats.id, id))
      .limit(1);
    return row?.version ?? null;
  }

  /** Add-ons a boat currently offers, at their effective price (never the cost). */
  async getOfferedAddOns(boatId: string): Promise<PublicBoatAddOn[]> {
    const offered = await this.getBoatAddOns(boatId);
    return offered
      .filter((a) => a.isActive)
      .map((a) => ({
        id: a.id,
        addOnId: a.addOnId,
        name: a.name,
        description: a.description,
        category: a.category,
        priceCents: a.priceCents,
        isComplimentary: a.isComplimentary,
        imageUrl: a.imageUrl,
      }));
  }

  /** Featured boats in their set order. */
  async getFeaturedCards(): Promise<BoatCard[]> {
    const rows = await db
      .select(cardColumns)
      .from(boats)
      .where(and(eq(boats.active, true), eq(boats.featured, true)))
      .orderBy(asc(boats.featuredOrder));
    return this.withPrices(rows);
  }

  /** Boats offered for multi-day term charters. */
  async getTermCharterCards(limit: number): Promise<BoatCard[]> {
    const rows = await db
      .select(cardColumns)
      .from(boats)
      .where(and(eq(boats.active, true), eq(boats.termCharter, true)))
      .orderBy(desc(boats.lengthFt))
      .limit(limit);
    return this.withPrices(rows);
  }

  /** One page of search results and the total match count. */
  async searchActiveCards({
    where,
    orderBy,
    limit,
    offset,
  }: {
    where: SQL | undefined;
    orderBy: SQL[];
    limit: number;
    offset: number;
  }): Promise<{ cards: BoatCard[]; totalCount: number }> {
    const conditions = and(eq(boats.active, true), where);
    const [rows, [{ value }]] = await Promise.all([
      // The id breaks ties, so a page never repeats or skips a boat.
      db
        .select(cardColumns)
        .from(boats)
        .where(conditions)
        .orderBy(...orderBy, asc(boats.id))
        .limit(limit)
        .offset(offset),
      db.select({ value: count() }).from(boats).where(conditions),
    ]);
    return { cards: await this.withPrices(rows), totalCount: value };
  }

  /** Map pins for these cards (boats without a location are skipped), priced from their "from" price. */
  async getMapPins(cards: BoatCard[]): Promise<BoatLocation[]> {
    if (cards.length === 0) return [];
    const rows = await db
      .select({
        id: boats.id,
        name: boats.name,
        category: boats.category,
        imageUrl: boats.mainImage,
        latitude: sql<number>`ST_Y(${boats.location}::geometry)`.mapWith(Number),
        longitude: sql<number>`ST_X(${boats.location}::geometry)`.mapWith(Number),
      })
      .from(boats)
      .where(
        and(
          inArray(
            boats.id,
            cards.map((card) => card.id)
          ),
          isNotNull(boats.location)
        )
      );

    const fromById = new Map(cards.map((card) => [card.id, card.fromCents]));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      latitude: row.latitude,
      longitude: row.longitude,
      category: row.category,
      price: (fromById.get(row.id) ?? 0) / 100,
      imageUrl: row.imageUrl ?? undefined,
    }));
  }

  /** How many active boats each category has, most first. */
  async getActiveCategoryCounts(): Promise<
    { category: (typeof boats.$inferSelect)["category"]; count: number }[]
  > {
    return db
      .select({ category: boats.category, count: count() })
      .from(boats)
      .where(eq(boats.active, true))
      .groupBy(boats.category)
      .orderBy(desc(count()));
  }

  /** Ids of active boats (featured ones only, when asked). */
  async getActiveBoatIds({ featuredOnly = false } = {}): Promise<string[]> {
    const rows = await db
      .select({ id: boats.id })
      .from(boats)
      .where(and(eq(boats.active, true), featuredOnly ? eq(boats.featured, true) : undefined));
    return rows.map((row) => row.id);
  }

  /** Every active boat with what its page says of it, by name: what Marketing may write about. */
  async getMarketingBoats(): Promise<MarketingBoat[]> {
    const rows = await db
      .select({
        id: boats.id,
        name: boats.name,
        displayTitle: boats.displayTitle,
        category: boats.category,
        make: boatMakes.name,
        model: boatModels.name,
        lengthFt: boats.lengthFt,
        capacity: boats.capacity,
        location: boats.locationLabel,
        regionId: boats.regionId,
        features: boats.features,
        description: boats.description,
        imageUrl: boats.mainImage,
        gallery: boats.galleryImages,
        reviewedAt: boats.listingReviewedAt,
        createdAt: boats.createdAt,
        cleaningFeeCents: boats.cleaningFeeCents,
      })
      .from(boats)
      .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
      .leftJoin(boatModels, eq(boatModels.id, boats.modelId))
      .where(eq(boats.active, true));
    const rates = await this.getActiveRates(rows.map((row) => row.id));
    const serviceFeeBps = await this.serviceFeeBps();
    return rows
      .map(({ name, displayTitle, reviewedAt, createdAt, cleaningFeeCents, ...boat }) => {
        const priced = rates.filter((r) => r.boatId === boat.id && r.guestPriceCents > 0);
        const cents = allInFromCents({ rates: priced, cleaningFeeCents, serviceFeeBps });
        const [cheapest] = priced.sort((a, b) => a.guestPriceCents - b.guestPriceCents);
        return {
          ...boat,
          name: displayTitle || name,
          location: placeLabel(boat.location),
          from:
            cents === null ? null : { cents, lasts: rateLength(cheapest.unit, cheapest.quantity) },
          gallery: boat.gallery ?? [],
          // An owner's listing starts when it was approved, any other when it was made.
          listedAt: reviewedAt ?? createdAt,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // ========================================
  // STAFF PICKERS
  // ========================================

  /**
   * Boats for the staff pickers (trip composer, trip page), largest first.
   * Optional search by name, make, model, location (min 2 chars). A listing
   * its owner is still writing can't be booked.
   */
  async getBoatsForAdminSelect(search?: string): Promise<BoatForAdminSelect[]> {
    const term = search?.trim();
    const rows = await db
      .select(adminSelectColumns)
      .from(boats)
      .leftJoin(regions, eq(regions.id, boats.regionId))
      .where(
        and(
          eq(boats.listingStatus, "APPROVED"),
          term && term.length >= 2
            ? or(
                ilike(boats.name, `%${term}%`),
                makeOrModelLike(`%${term}%`),
                ilike(boats.locationLabel, `%${term}%`)
              )
            : undefined
        )
      )
      .orderBy(desc(boats.lengthFt))
      .limit(50);
    return rows.map(toPickerRow);
  }

  /** One boat in the picker shape (shows the current selection). */
  async getBoatForAdminSelect(id: string): Promise<BoatForAdminSelect | null> {
    const [boat] = await db
      .select(adminSelectColumns)
      .from(boats)
      .leftJoin(regions, eq(regions.id, boats.regionId))
      .where(eq(boats.id, id))
      .limit(1);
    return boat ? toPickerRow(boat) : null;
  }

  // ========================================
  // FLEET MANAGEMENT
  // ========================================

  /** One page of the fleet, filtered, largest first. Price filters are dollars on the cheapest rate. */
  async getAllBoats(filters?: BoatFilterInput): Promise<PaginatedBoatsResponse> {
    const { page, limit, offset } = resolveAdminListPagination(filters);
    const where: (SQL | undefined)[] = [];

    if (filters?.search) {
      const term = `%${filters.search}%`;
      where.push(
        or(
          ilike(boats.name, term),
          makeOrModelLike(term),
          ilike(boats.locationLabel, term),
          ilike(boats.description, term)
        )
      );
    }
    if (filters?.active !== undefined) where.push(eq(boats.active, filters.active));
    if (filters?.regionId) where.push(eq(boats.regionId, filters.regionId));
    if (filters?.noRegion) where.push(isNull(boats.regionId));
    if (filters?.ownerAccountId) where.push(eq(boats.ownerAccountId, filters.ownerAccountId));
    if (filters?.noRate) where.push(sql`${cheapestRateSql} IS NULL`);

    const whereClause = and(...where);
    const [rows, [{ value: totalCount, owners, fleetOnly }], held] = await Promise.all([
      db
        .select({
          id: boats.id,
          name: boats.name,
          category: boats.category,
          capacity: boats.capacity,
          lengthFt: boats.lengthFt,
          active: boats.active,
          featured: boats.featured,
          mainImage: boats.mainImage,
          createdAt: boats.createdAt,
          ownerAccountId: boats.ownerAccountId,
          regionId: boats.regionId,
          locationLabel: boats.locationLabel,
          ownerName: ownerAccounts.name,
          ownerIsHouse: ownerAccounts.isHouse,
          listingStatus: boats.listingStatus,
          fromCents: sql<number | null>`${cheapestRateSql}`.mapWith((v: unknown) =>
            v == null ? null : Number(v)
          ),
        })
        .from(boats)
        .leftJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
        .where(whereClause)
        .orderBy(desc(boats.lengthFt), asc(boats.id))
        .limit(limit)
        .offset(offset),
      db
        .select({
          value: count(),
          owners: sql<number>`count(distinct ${boats.ownerAccountId})`.mapWith(Number),
          fleetOnly: sql<boolean>`coalesce(bool_and(${ownerAccounts.isHouse}), true)`.mapWith(
            Boolean
          ),
        })
        .from(boats)
        .leftJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
        .where(whereClause),
      db.selectDistinct({ regionId: boats.regionId }).from(boats),
    ]);

    return {
      boats: rows.map(({ listingStatus, ...r }) => ({
        ...r,
        locationLabel: placeLabel(r.locationLabel),
        ownerIsHouse: r.ownerIsHouse ?? false,
        awaitingSetup: !r.active && listingStatus !== "APPROVED",
      })),
      totalCount,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      // One owner's boats still name the owner, unless the filter already does.
      columns: { owner: owners > 1 || (!fleetOnly && !filters?.ownerAccountId) },
      regionsWithBoats: held.map((r) => r.regionId).filter((id) => id !== null),
    };
  }

  /** Where the region's other live boats are kept: what a boat's map point is checked against (placeWarning). */
  async getRegionPoints(regionId: RegionId, exceptBoatId: string): Promise<MapPoint[]> {
    return db
      .select({
        lat: sql<number>`ST_Y(${boats.location}::geometry)`.mapWith(Number),
        lng: sql<number>`ST_X(${boats.location}::geometry)`.mapWith(Number),
      })
      .from(boats)
      .where(
        and(
          eq(boats.regionId, regionId),
          eq(boats.active, true),
          ne(boats.id, exceptBoatId),
          isNotNull(boats.location)
        )
      );
  }

  /** Everything about a boat, active or not: owner, every rate with its net, add-ons, map point, clock. */
  async getBoatDetail(id: string): Promise<BoatDetail | null> {
    const [boat] = await db
      .select({
        ...getTableColumns(boats),
        make: boatMakes.name,
        model: boatModels.name,
        ownerAccountName: ownerAccounts.name,
        ownerIsHouse: ownerAccounts.isHouse,
        regionTimezone: regions.timezone,
        latitude: sql<number | null>`ST_Y(${boats.location}::geometry)`.mapWith(Number),
        longitude: sql<number | null>`ST_X(${boats.location}::geometry)`.mapWith(Number),
      })
      .from(boats)
      .leftJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
      .leftJoin(regions, eq(regions.id, boats.regionId))
      .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
      .leftJoin(boatModels, eq(boatModels.id, boats.modelId))
      .where(eq(boats.id, id))
      .limit(1);
    if (!boat) return null;

    const rates = await getRates(db, id, { includeInactive: true });
    const offeredAddOns = await this.getBoatAddOns(id);
    const { latitude, longitude, regionTimezone, ...row } = boat;
    return {
      ...row,
      locationLabel: placeLabel(row.locationLabel),
      timezone: timezoneOf(regionTimezone),
      ownerIsHouse: boat.ownerIsHouse ?? false,
      rates: rates.map((r) => ({ ...r, hasOwnerNet: r.ownerNetCents !== null })),
      boatAddOns: offeredAddOns,
      locationCoordinates:
        latitude != null && longitude != null ? { lat: latitude, lng: longitude } : null,
    };
  }

  /**
   * A new boat from the New boat sheet. It starts hidden, at the default
   * markup and turnaround, with no rates: staff finish it on its boat page,
   * then turn it on.
   */
  async createBoat(input: CreateBoatInput): Promise<{ id: string }> {
    const { make, model, ...values } = input;
    // Admins pick or type names; new makes and models they add count as checked.
    const { makeId, modelId } = await resolveMakeAndModel({ make, model }, { canAdd: true });
    return inTransaction(async (tx) => {
      const [owner] = await tx
        .select({ id: ownerAccounts.id })
        .from(ownerAccounts)
        .where(eq(ownerAccounts.id, values.ownerAccountId))
        .limit(1);
      if (!owner) throw new InvalidFields({ ownerAccountId: ["Choose the boat's owner."] });
      const [row] = await tx
        .insert(boats)
        .values({
          ...values,
          makeId,
          modelId,
          features: [],
          active: false,
        })
        .returning({ id: boats.id });
      return row;
    });
  }

  /**
   * The boat's listing details and add-ons (one transaction). An offered
   * add-on's price, Included at no charge and cost left out (offeredSaveFor)
   * keep what it has, or a new one starts with the catalog's, charged.
   */
  async updateBoat(id: string, input: BoatSave): Promise<void> {
    const { boatAddOns: addOnAssignments, locationCoordinates, make, model, ...values } = input;
    // The form always sends both; resolve them only when it does.
    const catalog =
      make !== undefined ? await resolveMakeAndModel({ make, model }, { canAdd: true }) : undefined;
    await inTransaction(async (tx) => {
      await tx
        .update(boats)
        .set({
          ...values,
          ...(catalog ? { makeId: catalog.makeId, modelId: catalog.modelId } : {}),
          ...(locationCoordinates !== undefined
            ? { location: locationSql(locationCoordinates) }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(boats.id, id));
      if (addOnAssignments !== undefined) await this.updateBoatAddOns(tx, id, addOnAssignments);
    });
  }

  /**
   * Deletes a boat. The database deletes its rates, add-ons, calendars and
   * blocks with it; a boat that has been on a trip is refused.
   */
  async deleteBoat(id: string): Promise<void> {
    try {
      await db.delete(boats).where(eq(boats.id, id));
    } catch (error) {
      if (pgErrorCode(error) === "23503") {
        throw new UserFacingError(
          "This boat has trips, so it can't be deleted. Turn it off instead.",
          409
        );
      }
      throw error;
    }
  }

  // ========================================
  // INTERNAL
  // ========================================

  /** Each card's all-in "from" price and its lowest hourly price. */
  private async withPrices(rows: CardRow[]): Promise<BoatCard[]> {
    if (rows.length === 0) return [];
    const [rates, serviceFeeBps] = [
      await this.getActiveRates(rows.map((r) => r.id)),
      await this.serviceFeeBps(),
    ];
    const byBoat = new Map<string, ActiveRate[]>();
    for (const rate of rates) byBoat.set(rate.boatId, [...(byBoat.get(rate.boatId) ?? []), rate]);
    return rows.map(({ cleaningFeeCents, ...card }) => {
      const boatRatesList = byBoat.get(card.id) ?? [];
      const hourly = boatRatesList
        .filter((r) => r.unit === "HOUR")
        .map((r) => r.guestPriceCents / r.quantity);
      return {
        ...card,
        locationLabel: placeLabel(card.locationLabel),
        fromCents: allInFromCents({ rates: boatRatesList, cleaningFeeCents, serviceFeeBps }),
        startingHourlyRate: hourly.length > 0 ? Math.round(Math.min(...hourly)) / 100 : 0,
      };
    });
  }

  /**
   * Offered add-ons for a boat, joined with the catalog. Effective price =
   * per-boat override ?? catalog default ?? 0 (0 also when complimentary).
   * Cost = per-boat cost ?? catalog default cost.
   */
  async getBoatAddOns(boatId: string): Promise<ResolvedBoatAddOn[]> {
    const rows = await db
      .select({
        id: boatAddOns.id,
        addOnId: boatAddOns.addOnId,
        name: addOns.name,
        description: addOns.description,
        category: addOns.category,
        overridePriceCents: boatAddOns.priceCents,
        defaultPriceCents: addOns.defaultPriceCents,
        overrideCostCents: boatAddOns.costCents,
        defaultCostCents: addOns.defaultCostCents,
        vendor: addOns.vendor,
        isComplimentary: boatAddOns.isComplimentary,
        isActive: boatAddOns.isActive,
        sortOrder: boatAddOns.sortOrder,
        imageUrl: addOns.imageUrl,
      })
      .from(boatAddOns)
      .innerJoin(addOns, eq(boatAddOns.addOnId, addOns.id))
      .where(eq(boatAddOns.boatId, boatId))
      .orderBy(asc(boatAddOns.sortOrder), asc(addOns.name));

    return rows.map((r) => ({
      ...r,
      priceCents: r.isComplimentary ? 0 : (r.overridePriceCents ?? r.defaultPriceCents ?? 0),
      costCents: r.overrideCostCents ?? r.defaultCostCents ?? null,
    }));
  }

  /**
   * Upserts a boat's offered add-ons inside the boat's transaction: updates
   * rows with ids, inserts new ones, deletes those no longer present. An
   * assignment without `costCents` (left out by a door for a viewer who may
   * not change it) keeps the cost it has; a new one takes the catalog's.
   */
  private async updateBoatAddOns(
    tx: Tx,
    boatId: string,
    assignments: BoatAddOnSave[]
  ): Promise<void> {
    const existing = await tx
      .select({ id: boatAddOns.id })
      .from(boatAddOns)
      .where(eq(boatAddOns.boatId, boatId));
    const incomingIds = new Set(assignments.map((a) => a.id).filter(Boolean));

    for (const [index, a] of assignments.entries()) {
      const values = {
        isActive: a.isActive,
        sortOrder: index,
        updatedAt: new Date(),
      };
      // Left out: the stored price, Included and cost stay (an update), or it starts with the
      // catalog's price and cost, charged (an insert).
      const money = {
        ...(a.priceCents === undefined ? {} : { priceCents: a.priceCents }),
        ...(a.isComplimentary === undefined ? {} : { isComplimentary: a.isComplimentary }),
        ...(a.costCents === undefined ? {} : { costCents: a.costCents }),
      };
      if (a.id) {
        await tx
          .update(boatAddOns)
          .set({ ...values, ...money })
          .where(and(eq(boatAddOns.id, a.id), eq(boatAddOns.boatId, boatId)));
      } else {
        await tx.insert(boatAddOns).values({
          ...values,
          priceCents: a.priceCents ?? null,
          isComplimentary: a.isComplimentary ?? false,
          costCents: a.costCents ?? null,
          boatId,
          addOnId: a.addOnId,
          createdAt: new Date(),
        });
      }
    }

    const idsToDelete = existing.filter((e) => !incomingIds.has(e.id)).map((e) => e.id);
    if (idsToDelete.length > 0) {
      await tx
        .delete(boatAddOns)
        .where(and(eq(boatAddOns.boatId, boatId), inArray(boatAddOns.id, idsToDelete)));
    }
  }
}

function toPickerRow(row: {
  id: string;
  name: string;
  mainImage: string | null;
  capacity: number;
  locationLabel: string | null;
  timezone: string | null;
}): BoatForAdminSelect {
  return {
    ...row,
    locationLabel: placeLabel(row.locationLabel),
    timezone: timezoneOf(row.timezone),
  };
}

/** A PostGIS point from the form's map pin; null clears it. */
function locationSql(c: { lat: number; lng: number } | null | undefined): SQL | null {
  return c ? sql`ST_SetSRID(ST_MakePoint(${c.lng}, ${c.lat}), 4326)` : null;
}

export const boatService = new BoatService();
