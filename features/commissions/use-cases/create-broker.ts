import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { insertBroker } from "../queries/brokers.writes";

export interface CreateBrokerInput {
  name: string;
  email: string | null;
  phone: string | null;
  isTeam: boolean;
  /** Their usual rate; null when there isn't one. */
  defaultCommissionBps: number | null;
  notes: string | null;
}

/**
 * A broker record with no login (PORTALS 9.6): a referrer on file (an
 * agency, a hotel desk). Only a broker who signs in has clients and earns
 * (rule 13.3), so this one has neither. Someone who should sign in is added
 * as staff with the broker role instead, which makes their broker record
 * (ensureBrokerForUser).
 */
export const createBroker: UseCase<CreateBrokerInput, { brokerId: string }> = async (ctx, input) => {
  requireActorCan(ctx.actor, { commission: ["manage"] });
  const name = input.name.trim();
  if (!name) throw new InvalidFields({ name: ["Give the broker a name."] });
  const phone = normalizePhone(input.phone);
  if (input.phone?.trim() && !phone) throw new InvalidFields({ phone: ["That phone number looks too short."] });
  const { id } = await insertBroker(ctx.tx, {
    name,
    email: normalizeEmail(input.email),
    phone,
    isTeam: input.isTeam,
    defaultCommissionBps: input.defaultCommissionBps,
    notes: input.notes?.trim() || null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return { brokerId: id };
};
