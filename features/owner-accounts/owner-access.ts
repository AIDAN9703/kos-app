import "server-only";

import { cookies, headers } from "next/headers";
import { cache } from "react";
import { db } from "@/database/client";
import { ownerActor, type OwnerActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan, assertSignedIn, can, type SessionUser } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { OPEN_AS_OWNER, OWNER_MONEY } from "./domain/staff-access";
import { OWNER_ACCOUNT_COOKIE } from "./owner-accounts.constants";
import type { OwnerMembership } from "./owner-accounts.types";
import { membershipsForUser, ownerAccountAsOwner } from "./queries/members.reads";

/**
 * Who is asking, in the owner portal. The owner looked at always comes from
 * the session (one the person belongs to, picked by the switcher's cookie),
 * never from a URL. Owners see money; managers don't (rule 11.5).
 *
 * "Open as owner" (PORTALS 9.7): staff see one owner's portal as its Owner
 * does, read-only. The admin door sets OWNER_VIEW_COOKIE; it counts only
 * for someone who may see an owner's money too (OPEN_AS_OWNER: owner:view,
 * trip:view-economics and payout:view, which admins, super admins and
 * Finance hold), and
 * it's checked on every request that reads the cookie, not only when the
 * view starts. The money it shows follows those permissions, never the
 * view itself. In that view nothing can be written:
 * - every portal write is a server action, and the context refuses inside
 *   one (or any request with a form body) with ReadOnlyView;
 * - the context's actor throws ReadOnlyView when read, so no use case can
 *   run as the owner even from a page render.
 */

export interface OwnerContext {
  user: SessionUser;
  /** The owner being looked at. */
  current: OwnerMembership;
  memberships: OwnerMembership[];
  /** Owners see earnings and payout details; managers don't. */
  canSeeMoney: boolean;
  /** Staff's read-only "Open as owner": every write is refused. */
  viewOnly: boolean;
  /** The actor the owner's use cases run as. */
  actor: OwnerActor;
}

/** The cookie that holds the owner staff opened as owner (path /owner, two hours). */
export const OWNER_VIEW_COOKIE = "kos_owner_view";
const OWNER_VIEW_HOURS = 2;

/** What a write in "Open as owner" gets. */
export class ReadOnlyView extends AccessDenied {
  constructor() {
    super("Open as owner is read-only. Nothing was saved.", 403);
    this.name = "ReadOnlyView";
  }
}

/**
 * The owners a person may open in the portal. The house account (KOS fleet)
 * is never one: its boats are KOS's, run from the admin.
 */
async function portalMemberships(userId: string): Promise<OwnerMembership[]> {
  return (await membershipsForUser(db, userId)).filter((m) => !m.isHouse);
}

/** A server action, or any request carrying a form body: how the portal writes. */
async function isWriteRequest(): Promise<boolean> {
  const h = await headers();
  if (h.has("next-action")) return true;
  return /multipart\/form-data|application\/x-www-form-urlencoded/i.test(
    h.get("content-type") ?? ""
  );
}

/**
 * The owner staff opened as owner, or null (no cookie, not allowed to
 * open one, no such owner, KOS fleet). The cookie is only an owner's id, so
 * this, not startOwnerView, is the real gate.
 */
async function viewedOwner(user: SessionUser): Promise<OwnerMembership | null> {
  const id = (await cookies()).get(OWNER_VIEW_COOKIE)?.value;
  if (!id || !isUuid(id) || !can(user, OPEN_AS_OWNER)) return null;
  const account = await ownerAccountAsOwner(db, id);
  return account && !account.isHouse ? account : null;
}

/** Who's signed in, and which of their owners they're looking at (once per request). */
export const getMyOwnerContext = cache(async (): Promise<OwnerContext> => {
  const user = await assertSignedIn();
  const viewed = await viewedOwner(user);
  if (viewed) {
    if (await isWriteRequest()) throw new ReadOnlyView();
    return {
      user,
      current: viewed,
      memberships: [viewed],
      canSeeMoney: can(user, OWNER_MONEY),
      viewOnly: true,
      get actor(): OwnerActor {
        throw new ReadOnlyView();
      },
    };
  }
  const memberships = await portalMemberships(user.id);
  if (memberships.length === 0) throw new AccessDenied();
  const chosen = (await cookies()).get(OWNER_ACCOUNT_COOKIE)?.value;
  const current = memberships.find((m) => m.accountId === chosen) ?? memberships[0];
  return {
    user,
    current,
    memberships,
    canSeeMoney: current.role === "OWNER",
    viewOnly: false,
    actor: ownerActor(user, current.accountId, current.role),
  };
});

/**
 * The signed-in person, with the Owner role in the owner they're looking at
 * (its money and payout details). In "Open as owner", only with the money
 * permissions too, which the view already needs.
 */
export async function assertMyOwnerRole(): Promise<OwnerContext> {
  const context = await getMyOwnerContext();
  if (context.current.role !== "OWNER" || !context.canSeeMoney) throw new AccessDenied();
  return context;
}

/** Is this person in that owner account? (The switcher only offers their own.) */
export async function isMyOwner(accountId: string): Promise<boolean> {
  const user = await assertSignedIn();
  const memberships = await portalMemberships(user.id);
  return memberships.some((m) => m.accountId === accountId);
}

/** Is someone on staff looking through "Open as owner" right now? */
export async function isViewingAsOwner(): Promise<boolean> {
  return (await viewedOwner(await assertSignedIn())) !== null;
}

/**
 * "Open as owner" on the owner face: for someone who may see the owner's
 * money (OPEN_AS_OWNER: admins, super admins and Finance), and never KOS
 * fleet (it has no portal). The
 * view lasts two hours or until Back to admin.
 */
export async function startOwnerView(accountId: string): Promise<void> {
  await assertCan(OPEN_AS_OWNER);
  const account = isUuid(accountId) ? await ownerAccountAsOwner(db, accountId) : null;
  if (!account) throw new AccessDenied("That owner isn't there.", 404);
  if (account.isHouse) throw new AccessDenied("KOS fleet has no owner portal.", 404);
  (await cookies()).set(OWNER_VIEW_COOKIE, account.accountId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/owner",
    maxAge: OWNER_VIEW_HOURS * 60 * 60,
  });
}

/** Ends "Open as owner"; returns the owner that was open, for the way back. */
export async function endOwnerView(): Promise<string | null> {
  const jar = await cookies();
  const id = jar.get(OWNER_VIEW_COOKIE)?.value ?? null;
  jar.set(OWNER_VIEW_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/owner", maxAge: 0 });
  return id && isUuid(id) ? id : null;
}
