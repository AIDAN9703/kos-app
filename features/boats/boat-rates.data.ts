import "server-only";

import { notImplemented } from "@/shared/lib/errors";
import type { RateFact } from "@/shared/money";

export async function getBoatRates(
  _boatId: string
): Promise<
  (RateFact & { label: string | null; guestPriceSetByStaff: boolean; sortOrder: number })[]
> {
  throw notImplemented("features/boats/boat-rates.data.ts#getBoatRates");
}

export async function saveBoatRates(_raw: unknown): Promise<void> {
  throw notImplemented("features/boats/boat-rates.data.ts#saveBoatRates");
}

export async function saveBoatBookingSettings(_raw: unknown): Promise<void> {
  throw notImplemented("features/boats/boat-rates.data.ts#saveBoatBookingSettings");
}
