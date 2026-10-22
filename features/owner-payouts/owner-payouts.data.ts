import "server-only";

import { notImplemented } from "@/shared/lib/errors";
import type { OwnerPayouts, OwnerPayoutSetup } from "./payout.types";

export async function getMyPayoutSetup(): Promise<OwnerPayoutSetup> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#getMyPayoutSetup");
}

/** Starts (or continues) direct deposit setup; returns the Stripe page to send them to. */
export async function startMyDirectDeposit(): Promise<string> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#startMyDirectDeposit");
}

/** Back from Stripe: reads where their setup stands. */
export async function syncMyDirectDeposit(): Promise<OwnerPayoutSetup> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#syncMyDirectDeposit");
}

export async function openMyStripeDashboard(): Promise<string> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#openMyStripeDashboard");
}

export async function saveMyZelle(_input: unknown): Promise<void> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#saveMyZelle");
}

export async function chooseMyPayoutMethod(_method: unknown): Promise<void> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#chooseMyPayoutMethod");
}

export async function getOwnerPayouts(_accountId: string): Promise<OwnerPayouts> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#getOwnerPayouts");
}

/** What direct deposit owners will be paid from KOS's Stripe balance soon (keep it there). */
export async function getDirectDepositOutlook(): Promise<{
  dueNowCents: number;
  comingCents: number;
}> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#getDirectDepositOutlook");
}

/** Owed now per owner, for the owners list. */
export async function getOwedNowByOwner(): Promise<Map<string, number>> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#getOwedNowByOwner");
}

/** Staff record a Zelle (or outside-the-app) payout for one trip boat. */
export async function recordOwnerZellePayout(_accountId: string, _input: unknown): Promise<void> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#recordOwnerZellePayout");
}

/** Voids a recorded payout with a new negative row (replaces removing it). */
export async function voidOwnerPayout(_raw: unknown): Promise<void> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#voidOwnerPayout");
}

/** Re-reads an owner's Stripe setup (e.g. after they finish it). */
export async function refreshOwnerDirectDeposit(_accountId: string): Promise<OwnerPayoutSetup> {
  throw notImplemented("features/owner-payouts/owner-payouts.data.ts#refreshOwnerDirectDeposit");
}
