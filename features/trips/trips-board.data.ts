import "server-only";

import type { TripStage } from "@/shared/domain/values";
import { notImplemented } from "@/shared/lib/errors";
import type { BoardRow } from "./board.types";

/** The trips board: one page of rows for the filters in raw (TripListFilters). */
export async function getTripsBoard(_raw: unknown): Promise<{ rows: BoardRow[]; total: number }> {
  throw notImplemented("features/trips/trips-board.data.ts#getTripsBoard");
}

/** How many trips the viewer sees in each stage. */
export async function getBoardCounts(): Promise<Record<TripStage, number>> {
  throw notImplemented("features/trips/trips-board.data.ts#getBoardCounts");
}

export async function claimTripFromBoard(_id: string): Promise<void> {
  throw notImplemented("features/trips/trips-board.data.ts#claimTripFromBoard");
}

/** Null unassigns. */
export async function assignTripFromBoard(_id: string, _userId: string | null): Promise<void> {
  throw notImplemented("features/trips/trips-board.data.ts#assignTripFromBoard");
}

/** Admins and brokers a trip can be assigned to. */
export async function getAssignableStaff(): Promise<{ userId: string; name: string }[]> {
  throw notImplemented("features/trips/trips-board.data.ts#getAssignableStaff");
}
