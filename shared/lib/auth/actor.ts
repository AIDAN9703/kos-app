import type { ActorKind } from "@/shared/domain/values";
import { AccessDenied } from "@/shared/lib/errors";
import { rolesCan, type PermissionRequest, type Role } from "./permissions";
import type { SessionUser } from "./session-user";

/**
 * Who a use case acts for. Doors build one from the session (staffActor,
 * guestActor, ownerActor), the Stripe webhook uses STRIPE_ACTOR, and jobs
 * and auth hooks use cronActor and systemActor. Every event row records it
 * (actorFields). Pure: no session lookup, safe anywhere.
 */
export type StaffActor = { kind: "STAFF"; userId: string; roles: readonly Role[] };
export type GuestActor = { kind: "GUEST"; userId: string };
export type OwnerActor = {
  kind: "OWNER";
  userId: string;
  ownerAccountId: string;
  role: "OWNER" | "MANAGER";
};
export type StripeActor = { kind: "STRIPE"; eventId: string | null };
export type CronActor = { kind: "CRON"; job: string };
export type SystemActor = { kind: "SYSTEM"; reason: string };
export type Actor = StaffActor | GuestActor | OwnerActor | StripeActor | CronActor | SystemActor;

export const STRIPE_ACTOR: StripeActor = { kind: "STRIPE", eventId: null };

export function cronActor(job: string): CronActor {
  return { kind: "CRON", job };
}

export function systemActor(reason: string): SystemActor {
  return { kind: "SYSTEM", reason };
}

/**
 * Staff (portal:admin, isStaff) or a broker. Anyone else is refused
 * (AccessDenied, 403). Past this, every use case asks its own permission.
 */
export function staffActor(user: SessionUser): StaffActor {
  if (!user.isStaff && !user.isBroker) throw new AccessDenied();
  return { kind: "STAFF", userId: user.id, roles: [...user.roles] };
}

export function guestActor(user: SessionUser): GuestActor {
  return { kind: "GUEST", userId: user.id };
}

export function ownerActor(
  user: SessionUser,
  ownerAccountId: string,
  role: "OWNER" | "MANAGER"
): OwnerActor {
  return { kind: "OWNER", userId: user.id, ownerAccountId, role };
}

/**
 * May this actor do it? Staff by their roles. Stripe, cron and the system
 * always may: the door that let them in already checked. Guests and owners
 * never hold a statement; their access is checked by row (assertMyTrip,
 * the owner membership checks).
 */
export function actorCan(actor: Actor, request: PermissionRequest): boolean {
  switch (actor.kind) {
    case "STAFF":
      return rolesCan([...actor.roles], request);
    case "STRIPE":
    case "CRON":
    case "SYSTEM":
      return true;
    case "GUEST":
    case "OWNER":
      return false;
  }
}

/** For rules that depend on the data, checked inside the use case. AccessDenied (403). */
export function requireActorCan(actor: Actor, request: PermissionRequest, message?: string): void {
  if (!actorCan(actor, request)) throw new AccessDenied(message, 403);
}

/** The actor columns of an event row. */
export function actorFields(actor: Actor): { actorKind: ActorKind; actorUserId: string | null } {
  switch (actor.kind) {
    case "STAFF":
    case "GUEST":
    case "OWNER":
      return { actorKind: actor.kind, actorUserId: actor.userId };
    case "STRIPE":
    case "CRON":
    case "SYSTEM":
      return { actorKind: actor.kind, actorUserId: null };
  }
}
