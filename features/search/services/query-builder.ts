import "server-only";

import { boats, boatCategoryEnum } from "@/database/schema";
import { SearchParamsType } from "@/shared/lib/types/types";
import { and, asc, desc, eq, gte, inArray, lte, sql, type AnyColumn, type SQL } from "drizzle-orm";
import {
  parseArrayParam,
  parseNumberParam,
  parseStringParam,
} from "@/shared/lib/utils/search-params-utils";
import { REGION_IDS, type RegionId } from "@/shared/domain/values";
import { searchAmenity } from "@/features/search/lib/amenities";

type BoatCategory = (typeof boatCategoryEnum.enumValues)[number];
const isBoatCategory = (value: string): value is BoatCategory =>
  (boatCategoryEnum.enumValues as readonly string[]).includes(value);
const isRegionId = (value: string): value is RegionId =>
  (REGION_IDS as readonly string[]).includes(value);

/**
 * Service for building complex database queries for boat search
 */
export class SearchQueryBuilder {
  private conditions: SQL[] = [];
  private orderBy: SQL[] = [];
  /** The all-in "from" price in cents (rule 4.1), for the price filter and sorting. */
  private readonly fromPrice: SQL<number | null>;

  constructor(fromPrice: SQL<number | null>) {
    this.fromPrice = fromPrice;
    // Always start with active boats only
    this.conditions = [eq(boats.active, true)];
    this.orderBy = [desc(boats.featured), asc(boats.id)];
  }

  /**
   * Add exclusion filter (exclude specific boat IDs)
   */
  addExclusionFilter(searchParams: SearchParamsType): this {
    const exclude = parseStringParam(searchParams.exclude);
    if (exclude) {
      this.conditions.push(sql`${boats.id} != ${exclude}`);
    }
    return this;
  }

  /**
   * Add category filters with support for multiple categories
   */
  addCategoryFilter(searchParams: SearchParamsType): this {
    if (searchParams.category && searchParams.category !== "all") {
      const categories = parseArrayParam(searchParams.category);

      if (categories.length > 0) {
        const validCategories = categories.filter(isBoatCategory);

        if (validCategories.length === 1) {
          this.conditions.push(eq(boats.category, validCategories[0]));
        } else if (validCategories.length > 1) {
          this.conditions.push(inArray(boats.category, validCategories));
        }
      }
    }
    return this;
  }

  /** The region the boat sails in (`?region=miami`). An unknown region filters nothing. */
  addRegionFilter(searchParams: SearchParamsType): this {
    const region = parseStringParam(searchParams.region);
    if (region && isRegionId(region)) {
      this.conditions.push(eq(boats.regionId, region));
    }
    return this;
  }

  /**
   * Price range filters (dollars) on the all-in "from" price: the cheapest
   * active rate, the cleaning fee and the service fee. Boats without a rate
   * have no price and drop out of a price filter.
   */
  addPriceFilter(searchParams: SearchParamsType): this {
    const minPrice = parseNumberParam(searchParams.minPrice);
    const maxPrice = parseNumberParam(searchParams.maxPrice);
    if (minPrice !== null)
      this.conditions.push(sql`${this.fromPrice} >= ${Math.round(minPrice * 100)}`);
    if (maxPrice !== null)
      this.conditions.push(sql`${this.fromPrice} <= ${Math.round(maxPrice * 100)}`);
    return this;
  }

  /**
   * Add numeric range filters for boat specifications
   */
  addSpecificationFilters(searchParams: SearchParamsType): this {
    const addNumericFilter = (
      param: string | string[] | undefined,
      field: AnyColumn,
      operator: typeof gte | typeof lte
    ) => {
      const value = parseNumberParam(param);
      if (value !== null) {
        this.conditions.push(operator(field, value));
      }
    };

    // Apply all numeric filters
    addNumericFilter(searchParams.minLength, boats.lengthFt, gte);
    addNumericFilter(searchParams.maxLength, boats.lengthFt, lte);
    addNumericFilter(searchParams.minYear, boats.yearBuilt, gte);
    addNumericFilter(searchParams.maxYear, boats.yearBuilt, lte);
    addNumericFilter(searchParams.passengers, boats.capacity, gte);

    return this;
  }

  /**
   * Add location/bounding box filters for geographic search
   */
  addLocationFilter(searchParams: SearchParamsType): this {
    const ne_lat = parseNumberParam(searchParams.ne_lat);
    const ne_lng = parseNumberParam(searchParams.ne_lng);
    const sw_lat = parseNumberParam(searchParams.sw_lat);
    const sw_lng = parseNumberParam(searchParams.sw_lng);

    if (ne_lat !== null && ne_lng !== null && sw_lat !== null && sw_lng !== null) {
      if (ne_lat > sw_lat && ne_lng > sw_lng) {
        this.conditions.push(
          sql`ST_Intersects(
            ${boats.location},
            ST_MakeEnvelope(${sw_lng}, ${sw_lat}, ${ne_lng}, ${ne_lat}, 4326)
          )`
        );
      }
    }
    return this;
  }

  /**
   * Amenities (`?features=sound,shade`): the boat has a feature with one of
   * each picked amenity's words (lib/amenities.ts). An id the search doesn't
   * know filters nothing.
   */
  addAmenityFilter(searchParams: SearchParamsType): this {
    for (const id of parseArrayParam(searchParams.features)) {
      const amenity = searchAmenity(id);
      if (!amenity) continue;
      const patterns = sql.join(
        amenity.words.map((word) => sql`${`%${word}%`}`),
        sql`, `
      );
      this.conditions.push(
        sql`EXISTS (SELECT 1 FROM unnest(${boats.features}) AS feature WHERE feature ILIKE ANY(ARRAY[${patterns}]::text[]))`
      );
    }
    return this;
  }

  /**
   * The order (`?sort=`). Recommended, the default, is featured boats first,
   * then the newest. Every order ends on the boat's id: without a last word
   * that never ties, two boats with the same price (or length) could swap
   * between pages, and a boat would show twice or not at all.
   */
  addSorting(searchParams: SearchParamsType): this {
    const chosen: Record<string, SQL[]> = {
      price_asc: [sql`${this.fromPrice} ASC NULLS LAST`],
      price_desc: [sql`${this.fromPrice} DESC NULLS LAST`],
      length_asc: [asc(boats.lengthFt)],
      length_desc: [desc(boats.lengthFt)],
      newest: [desc(boats.createdAt)],
    };
    const sort = parseStringParam(searchParams.sort) ?? "";
    this.orderBy = [
      ...(chosen[sort] ?? [desc(boats.featured), desc(boats.createdAt)]),
      asc(boats.id),
    ];
    return this;
  }

  /**
   * Build complete query conditions
   */
  buildConditions(): SQL | undefined {
    return this.conditions.length > 1 ? and(...this.conditions) : this.conditions[0];
  }

  /**
   * Get order by clauses
   */
  getOrderBy(): SQL[] {
    return this.orderBy;
  }

  /**
   * Build a complete query builder with all common filters applied
   */
  static forSearch(
    searchParams: SearchParamsType,
    o: { fromPrice: SQL<number | null> }
  ): SearchQueryBuilder {
    return new SearchQueryBuilder(o.fromPrice)
      .addExclusionFilter(searchParams)
      .addCategoryFilter(searchParams)
      .addRegionFilter(searchParams)
      .addPriceFilter(searchParams)
      .addSpecificationFilters(searchParams)
      .addLocationFilter(searchParams)
      .addAmenityFilter(searchParams)
      .addSorting(searchParams);
  }
}
