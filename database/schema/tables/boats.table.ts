import { sql } from "drizzle-orm";
import { pgTable, text, integer, smallint, boolean, doublePrecision, uuid, timestamp, index, geometry, check, foreignKey } from "drizzle-orm/pg-core";
import { boatCategoryEnum, boatListingStatusEnum, boatManagedByEnum, timezoneEnum } from "@/database/schema/enums";
import { users } from "@/database/schema/tables";
import { boatMakes } from "./boatMakes.table";
import { boatModels } from "./boatModels.table";
import { ownerAccounts } from "./ownerAccounts.table";
import { regions } from "./regions.table";
import { cents } from "../columns";


export const boats = pgTable("boat",{
    // Core Information
    id: uuid("id").defaultRandom().notNull().primaryKey(),
    name: text("name").notNull(),
    displayTitle: text("display_title"),
    description: text("description"),
    category: boatCategoryEnum("category").notNull(),
    capacity: integer("capacity").notNull(), // Renamed from numOfPassengers
    active: boolean("active").default(false).notNull(),
    featured: boolean("featured").default(false),
    featuredOrder: integer("featured_order"), // Order for featured fleet display (lower = higher priority)
    
    // Owner Information
    /** Who the boat belongs to and who KOS pays (owner_account; KOS Yachts until its owner is set up). */
    ownerAccountId: uuid("owner_account_id")
      .notNull()
      .references(() => ownerAccounts.id, { onDelete: "restrict" }),
    ownerNotes: text("owner_notes"), // Added owner notes for internal use

    // Listing (self-serve "List your boat"; admin-made boats are KOS + APPROVED)
    managedBy: boatManagedByEnum("managed_by").default("KOS").notNull(),
    listingStatus: boatListingStatusEnum("listing_status").default("APPROVED").notNull(),
    listingSubmittedAt: timestamp("listing_submitted_at", { mode: "date", withTimezone: true }),
    listingReviewedAt: timestamp("listing_reviewed_at", { mode: "date", withTimezone: true }),
    listingReviewedByUserId: uuid("listing_reviewed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    /** What KOS asked the owner to fix when it sent the listing back. */
    listingReviewNote: text("listing_review_note"),
    /** Who captains it, as the owner described it (free text key; see owner-listing constants). */
    captainArrangement: text("captain_arrangement"),
    /**
     * KOS's markup on the owner's rates, percent: guest price = rate plus this,
     * rounded up to $5. 15 unless staff set it (required since 0087).
     */
    markupPercent: integer("markup_percent").default(15).notNull(),
    
    // Boat Specifications
    /** The make, from boat_make. Empty when it isn't listed (an owner picked "Other"). */
    makeId: uuid("make_id").references(() => boatMakes.id, { onDelete: "restrict" }),
    /** The model, always one of the make's (see the foreign key below). */
    modelId: uuid("model_id"),
    yearBuilt: integer("year_built"),
    lengthFt: integer("length_ft").notNull(),
    bathrooms: integer("bathrooms"),         // Renamed from numOfBathrooms
    showers: integer("showers"),             // Renamed from numOfShowers
    sleeps: integer("sleeps"),               // Renamed from sleepsNum
    range: integer("range"),                 // Nautical miles at cruising speed
    
    // Features
    features: text("features").array().notNull(),
    safetyEquipment: text("safety_equipment").array(), // Added safety equipment
    
    // Media
    mainImage: text("main_image"),           // Renamed from primaryPhoto
    galleryImages: text("gallery_images").array(), // Renamed from galleryPhotos
    
    // Pricing (all trip pricing is driven by tiers)
    // `currency` is the ISO 4217 code (e.g. "USD", "EUR") used for all tier
    // prices, fees, and downstream booking_pricing/payment records for this boat.
    currency: text("currency").default("USD").notNull(),
    depositAmount: doublePrecision("deposit_amount"),
    cleaningFee: doublePrecision("cleaning_fee"), // Added cleaning fee
    /** The cleaning fee in cents (USD), a line on every trip on this boat. Replaces cleaning_fee. */
    cleaningFeeCents: cents("cleaning_fee_cents"),
    
    // Location
    /** Where it runs trips, and so its time zone. A live boat needs one (boat_live_requires_region, 0087). */
    regionId: text("region_id").references(() => regions.id, { onDelete: "restrict" }),
    locationLabel: text("location_label"), // Human-readable label for the geo point
    location: geometry('location', { type: 'point', srid: 4326 }),
    timezone: timezoneEnum("timezone"), // IANA timezone identifier
    availableDestinations: text("available_destinations").array(),
    dockInfo: text("dock_info"),
    parkingInfo: text("parking_info"),        // Renamed from parkingNotes
    
    // Charter Options
    crewRequired: boolean("crew_required").default(true).notNull(),
    crewIncluded: boolean("crew_included").default(true).notNull(),
    dayCharter: boolean("day_charter").default(true).notNull(),
    termCharter: boolean("term_charter").default(false).notNull(),
    minimumCharterDays: integer("minimum_charter_days"),
    
    // Booking Options
    instantBook: boolean("instant_book").default(false).notNull(),
    /**
     * Turnaround time between charters (cleaning, refuel, crew change) in
     * minutes. Availability treats a trip as occupying [start − turnaround,
     * end + turnaround] — back-to-back bookings must clear this gap.
     * 30 by team decision (2026-10-07); 60 blocked normal back-to-back days.
     */
    turnaroundMinutes: integer("turnaround_minutes").default(30).notNull(),
    
    // Fuel Details
    fuelIncluded: boolean("fuel_included").default(false).notNull(),
    
    // Rules & Instructions
    rules: text("rules"),                     // Renamed from instructionsAndRules
    specialInstructions: text("special_instructions"),
    cancellationPolicy: text("cancellation_policy"), // Added cancellation policy
    
    // Documentation
    registrationNumber: text("registration_number"),
    hullId: text("hull_id"),
    insuranceInfo: text("insurance_info"),    // Simplified insurance fields
    insuranceExpiry: timestamp("insurance_expiry", { mode: "date", withTimezone: true }),
    
    // Availability
    minRentalHours: integer("min_rental_hours"), // Added minimum rental hours
    advanceBookingDays: integer("advance_booking_days"), // Added advance booking days
    /** Operating hours, in minutes after local midnight. Both empty means no limit. */
    operatingStartMinute: smallint("operating_start_minute"),
    operatingEndMinute: smallint("operating_end_minute"),
    /** How far ahead a trip must be booked, in hours (from advance_booking_days, which 0088 drops). */
    advanceNoticeHours: integer("advance_notice_hours"),
    /** Bumped to retire the boat's calendar feed links (the version is in the feed token). */
    feedTokenVersion: integer("feed_token_version").default(1).notNull(),
    
    averageRating: doublePrecision("average_rating"),
    totalReviews: integer("total_reviews").default(0),
    
    // Timestamps
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("boat_owner_account_idx").on(table.ownerAccountId),
    index("boat_category_idx").on(table.category),
    index("boat_spatial_idx").using("gist", table.location),
    index("boat_featured_idx").on(table.featured, table.featuredOrder), // For featured fleet queries
    // Search-specific indexes
    index("boat_search_name_idx").on(table.name),
    index("boat_listing_status_idx").on(table.listingStatus),
    // Only a reviewed listing can be live.
    check("boat_live_requires_approval", sql`NOT ${table.active} OR ${table.listingStatus} = 'APPROVED'`),
    // A live boat has a region, so its trips have a time zone (added by 0087).
    check("boat_live_requires_region", sql`NOT ${table.active} OR ${table.regionId} IS NOT NULL`),
    index("boat_make_idx").on(table.makeId),
    index("boat_model_idx").on(table.modelId),
    // A boat's model is always one of its make's.
    foreignKey({
      name: "boat_make_model_fk",
      columns: [table.makeId, table.modelId],
      foreignColumns: [boatModels.makeId, boatModels.id],
    }).onDelete("restrict"),
    check("boat_model_needs_make", sql`${table.modelId} IS NULL OR ${table.makeId} IS NOT NULL`),
    check("boat_markup_range", sql`${table.markupPercent} IS NULL OR ${table.markupPercent} BETWEEN 0 AND 50`),
    check("boat_cleaning_fee", sql`coalesce(${table.cleaningFeeCents}, 0) >= 0`),
    check("boat_operating_hours", sql`(${table.operatingStartMinute} IS NULL AND ${table.operatingEndMinute} IS NULL)
      OR (${table.operatingStartMinute} IS NOT NULL AND ${table.operatingEndMinute} IS NOT NULL
        AND 0 <= ${table.operatingStartMinute} AND ${table.operatingStartMinute} < ${table.operatingEndMinute}
        AND ${table.operatingEndMinute} <= 1440)`),
    check("boat_advance_notice", sql`coalesce(${table.advanceNoticeHours}, 0) >= 0`),
  ]
);