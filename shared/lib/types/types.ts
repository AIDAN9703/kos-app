import type { BoatCard, BoatLocation } from "@/features/boats/boat.types";
export type { BoatLocation } from "@/features/boats/boat.types";

// Search params type for filtering boats
export type SearchParamsType = {
  [key: string]: string | string[] | undefined;
  category?: string | string[];
  minPrice?: string;
  maxPrice?: string;
  minLength?: string;
  maxLength?: string;
  passengers?: string;
  location?: string;
  region?: string;
  date?: string;
  page?: string;
  sort?: string;
  features?: string | string[];
  amenities?: string | string[];
};

// Search results type
export interface SearchResults {
  boats: BoatCard[];
  totalCount: number;
  totalPages: number;
  locations: BoatLocation[]; 
}

export type ActionResponse<T> = {
  success: boolean;
  data?: T;
  error?: string;
  /** What to tell the person on success (toast text). */
  message?: string;
  /** Per-field messages for inline forms (InvalidFields). */
  fieldErrors?: Record<string, string[]>;
};

 
