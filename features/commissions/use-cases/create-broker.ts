import { logEvent } from "@/features/history/log";
import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorCan, actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { insertBroker } from "../queries/brokers.writes";

/**
 * A broker, a team member or an outside one, who can then be credited as
 * having brought a trip (rule 2.6). Staff who edit trips may add one; setting
 * a commission rate needs commission:manage (admins, rule 13) and is logged.
 * A broker needs no login: ensureBrokerForUser links the ones who have one.
 */
export const createBroker: UseCase<
  {
    name: string;
    email?: string | null;
    phone?: string | null;
    isTeam: boolean;
    defaultCommissionBps?: number | null;
  },
  { brokerId: string }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { trip: ["edit"] });

  const name = input.name.trim();
  if (name === "") throw new InvalidFields({ name: ["Enter the broker's name."] });

  const email = normalizeEmail(input.email);
  if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new InvalidFields({ email: ["Enter a real email address."] });
  }
  const phone = normalizePhone(input.phone);
  if (phone === null && (input.phone ?? "").trim() !== "") {
    throw new InvalidFields({ phone: ["Enter a phone number with at least 7 digits."] });
  }

  const rateBps = input.defaultCommissionBps ?? null;
  if (rateBps !== null) {
    if (!Number.isSafeInteger(rateBps) || rateBps < 0 || rateBps > 10_000) {
      throw new InvalidFields({
        defaultCommissionBps: ["A commission rate is between 0% and 100%."],
      });
    }
    if (!actorCan(ctx.actor, { commission: ["manage"] })) {
      throw new AccessDenied("Only an admin can set a commission rate.");
    }
    // Its event is logged on the user who set it (logCommissionRate).
    if (actorFields(ctx.actor).actorUserId === null) {
      throw new AccessDenied("A commission rate is set by a signed-in admin.");
    }
  }

  const { id } = await insertBroker(ctx.tx, {
    name,
    email,
    phone,
    isTeam: input.isTeam,
    defaultCommissionBps: rateBps,
  });
  if (rateBps !== null) await logCommissionRate(ctx, { brokerId: id, name, rateBps });
  return { brokerId: id };
};

/**
 * A commission rate is a money setting, so it's logged (section 6). An event
 * has no broker subject yet, so it's logged like a settings change: on the
 * user who set it, with the broker's id in its data.
 */
async function logCommissionRate(
  ctx: Ctx,
  r: { brokerId: string; name: string; rateBps: number }
): Promise<void> {
  await logEvent(ctx, {
    subjectUserId: actorFields(ctx.actor).actorUserId ?? undefined,
    type: EVENT_TYPES.SETTINGS_CHANGED,
    summary: `Commission rate for broker ${r.name} set to ${Number((r.rateBps / 100).toFixed(2))}%`,
    before: { defaultCommissionBps: null },
    after: { defaultCommissionBps: r.rateBps },
    data: { brokerId: r.brokerId },
  });
}
