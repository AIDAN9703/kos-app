import * as z from "zod";
import { boatCategoryEnum } from "@/database/schema";
import { OWNER_APPROVALS, REGION_IDS } from "@/shared/domain/values";
import { OWNER_APPROVAL_REQUIRED } from "./domain/owner-approval";

/**
 * The boat form's listing details: what the boat is and how it's shown.
 * What it costs and when it can be booked (region, live, Instant Book,
 * passenger limit, markup, cleaning fee, hours, notice, turnaround,
 * insurance) is saved by the booking settings, and its rates by the rates
 * editor (boat-rates.validation.ts), so those changes are checked and logged.
 */

// Per-boat add-on offering (which catalog add-on a boat offers, at what price and cost)
const boatAddOnAssignmentSchema = z.object({
  id: z.string().uuid("Invalid ID format").optional(), // boat_add_on row id (omit for new)
  addOnId: z.string().uuid("Invalid add-on"),
  priceCents: z.number().int().min(0).nullable().optional(), // null = use catalog default
  /** What it costs KOS on this boat; null = the catalog's default cost. */
  costCents: z.number().int().min(0).nullable().optional(),
  isComplimentary: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export type BoatAddOnAssignmentInput = z.infer<typeof boatAddOnAssignmentSchema>;

const OWNER_REQUIRED = "Choose the boat's owner.";

const imageUrl = z.string().refine((v) => !v || v.startsWith("http"), "Must be a valid URL");

const boatBaseSchema = z.object({
  // Core
  name: z.string().min(2, "Boat name is required"),
  displayTitle: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  category: z.enum(boatCategoryEnum.enumValues),
  featured: z.boolean().default(false),
  featuredOrder: z.number().int().nonnegative().optional().nullable(),

  // Owner: required, with no default (a new boat never falls back to the KOS fleet).
  ownerAccountId: z
    .string({ required_error: OWNER_REQUIRED, invalid_type_error: OWNER_REQUIRED })
    .uuid(OWNER_REQUIRED),
  ownerNotes: z.string().optional().nullable(),

  // Specs. Make and model are names, matched to the boat_make / boat_model catalog on save.
  make: z.string().trim().max(60, "Keep the make under 60 characters").optional().nullable(),
  model: z.string().trim().max(60, "Keep the model under 60 characters").optional().nullable(),
  yearBuilt: z
    .number()
    .int()
    .min(1900, "Year must be 1900 or later")
    .max(new Date().getFullYear() + 1, "Year can't be in the future")
    .optional()
    .nullable(),
  lengthFt: z.number().int().min(1, "Length must be at least 1 ft"),
  /** The legal passenger limit (rule 3.5). Set here for a new boat; after that, in the booking settings. */
  capacity: z.number().int().min(1, "Capacity must be at least 1"),
  bathrooms: z.number().int().nonnegative().optional().nullable(),
  showers: z.number().int().nonnegative().optional().nullable(),
  sleeps: z.number().int().nonnegative().optional().nullable(),
  range: z.number().int().nonnegative().optional().nullable(),

  // Features
  features: z.array(z.string()).min(1, "At least one feature is required"),
  safetyEquipment: z.array(z.string()).optional().nullable(),

  // Media (permissive URL validation for ImageKit and CDN URLs)
  mainImage: imageUrl.optional().nullable(),
  galleryImages: z.array(imageUrl).optional().nullable(),

  boatAddOns: z.array(boatAddOnAssignmentSchema).optional(),

  // Location
  locationLabel: z.string().optional().nullable(),
  locationCoordinates: z.object({ lat: z.number(), lng: z.number() }).optional().nullable(),
  availableDestinations: z.array(z.string()).optional().nullable(),
  dockInfo: z.string().optional().nullable(),
  parkingInfo: z.string().optional().nullable(),

  // Charter options
  crewRequired: z.boolean().default(true),
  crewIncluded: z.boolean().default(true),
  dayCharter: z.boolean().default(true),
  termCharter: z.boolean().default(false),
  minimumCharterDays: z.number().int().nonnegative().optional().nullable(),
  fuelIncluded: z.boolean().default(false),

  // Rules
  rules: z.string().optional().nullable(),
  specialInstructions: z.string().optional().nullable(),
  cancellationPolicy: z.string().optional().nullable(),

  // Documents
  registrationNumber: z.string().optional().nullable(),
  hullId: z.string().optional().nullable(),
  insuranceInfo: z.string().optional().nullable(),
  insuranceDocumentUrl: z.string().url().max(2000).optional().nullable(),
});

/**
 * A new boat, from the New boat sheet (PORTALS 9.8, wave 3): only what starts
 * it. It starts hidden; rates, photos and the rest are set on its boat page.
 * The owner and Ask or Pre-approved have no default (7.1); a KOS fleet boat is
 * saved as pre-approved whatever is sent (approvalToSave).
 */
export const createBoatSchema = z.object({
  name: z.string().trim().min(2, "Give the boat a name").max(120, "Keep the name under 120 characters"),
  make: boatBaseSchema.shape.make,
  model: boatBaseSchema.shape.model,
  category: z.enum(boatCategoryEnum.enumValues, { errorMap: () => ({ message: "Pick the type" }) }),
  lengthFt: z
    .number({ required_error: "Enter the length", invalid_type_error: "Enter the length" })
    .int("Length is in whole feet")
    .min(1, "Length must be at least 1 ft")
    .max(1000, "Check the length"),
  capacity: z
    .number({ required_error: "Enter the guest limit", invalid_type_error: "Enter the guest limit" })
    .int("The guest limit is a whole number")
    .min(1, "The guest limit is at least 1")
    .max(1000, "Check the guest limit"),
  regionId: z.enum(REGION_IDS, { errorMap: () => ({ message: "Pick the region" }) }),
  ownerAccountId: boatBaseSchema.shape.ownerAccountId,
  ownerApproval: z.enum(OWNER_APPROVALS, { errorMap: () => ({ message: OWNER_APPROVAL_REQUIRED }) }),
});

/**
 * Listing details of an existing boat. The passenger limit moves to the
 * booking settings, and the owner to the owner's page (changeBoatOwner and
 * correctBoatOwner own boat.owner_account_id).
 */
export const updateBoatSchema = boatBaseSchema.omit({ capacity: true, ownerAccountId: true }).partial();

/** The Boats list's ops filters (searchParams.ts). */
export interface BoatFilterInput {
  page?: number;
  limit?: number;
  search?: string;
  active?: boolean;
  regionId?: (typeof REGION_IDS)[number];
  ownerAccountId?: string;
  ownerApproval?: (typeof OWNER_APPROVALS)[number];
  /** Only boats with no active, priced rate: they can't be quoted. */
  noRate?: boolean;
}

export type CreateBoatInput = z.infer<typeof createBoatSchema>;
export type UpdateBoatInput = z.infer<typeof updateBoatSchema>;
