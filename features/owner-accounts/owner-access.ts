import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "@/database/client";
import { ownerActor, type OwnerActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { assertSignedIn, type SessionUser } from "@/shared/lib/utils/auth-utils";
import { OWNER_ACCOUNT_COOKIE } from "./owner-accounts.constants";
import type { OwnerMembership } from "./owner-accounts.types";
import { membershipsForUser } from "./queries/members.reads";

/**
 * Who is asking, in the owner portal. The owner looked at always comes from
 * the session (one the person belongs to, picked by the switcher's cookie),
 * never from a URL. Owners see money; managers don't (rule 11.5).
 */

export interface OwnerContext {
  user: SessionUser;
  /** The owner being looked at. */
  current: OwnerMembership;
  memberships: OwnerMembership[];
  /** Owners see earnings and payout details; managers don't. */
  canSeeMoney: boolean;
  /** The actor the owner's use cases run as. */
  actor: OwnerActor;
}

/**
 * The owners a person may open in the portal. The house account (KOS Yachts)
 * is never one: its boats are KOS's, run from the admin.
 */
async function portalMemberships(userId: string): Promise<OwnerMembership[]> {
  return (await membershipsForUser(db, userId)).filter((m) => !m.isHouse);
}

/** Who's signed in, and which of their owners they're looking at (once per request). */
export const getMyOwnerContext = cache(async (): Promise<OwnerContext> => {
  const user = await assertSignedIn();
  const memberships = await portalMemberships(user.id);
  if (memberships.length === 0) throw new AccessDenied();
  const chosen = (await cookies()).get(OWNER_ACCOUNT_COOKIE)?.value;
  const current = memberships.find((m) => m.accountId === chosen) ?? memberships[0];
  return {
    user,
    current,
    memberships,
    canSeeMoney: current.role === "OWNER",
    actor: ownerActor(user, current.accountId, current.role),
  };
});

/** The signed-in person, with the Owner role in the owner they're looking at. */
export async function assertMyOwnerRole(): Promise<OwnerContext> {
  const context = await getMyOwnerContext();
  if (context.current.role !== "OWNER") throw new AccessDenied();
  return context;
}

/** Is this person in that owner account? (The switcher only offers their own.) */
export async function isMyOwner(accountId: string): Promise<boolean> {
  const user = await assertSignedIn();
  const memberships = await portalMemberships(user.id);
  return memberships.some((m) => m.accountId === accountId);
}
