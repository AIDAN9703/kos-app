import "server-only";

import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { brokerIdSchema, brokerPatchSchema, createBrokerSchema } from "./broker.validation";
import { createBroker, updateBroker } from "./use-cases";

/**
 * Broker records (commission:manage, super admins). A broker can exist with no
 * login (PORTALS 9.6): a referrer on file, with no clients and no commission.
 * Brokers who sign in get their record from the broker role
 * (ensureBrokerForUser); only they have clients and earn.
 */

/** A broker with no login. Returns its id: their person page. */
export async function createBrokerRecord(raw: unknown): Promise<{ brokerId: string }> {
  const me = await assertCan({ commission: ["manage"] });
  const input = parseOrThrow(createBrokerSchema, raw);
  return runUseCase(
    createBroker,
    {
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      isTeam: input.isTeam,
      defaultCommissionBps: input.commissionPercent ?? null,
      notes: input.notes ?? null,
    },
    staffActor(me)
  );
}

/** One edit, from Broker rates or their person page. Field errors come back by field name. */
export async function updateBrokerRecord(rawId: unknown, rawPatch: unknown): Promise<void> {
  const me = await assertCan({ commission: ["manage"] });
  const brokerId = parseOrThrow(brokerIdSchema, rawId);
  const { commissionPercent, ...rest } = parseOrThrow(brokerPatchSchema, rawPatch);
  await runUseCase(
    updateBroker,
    {
      brokerId,
      patch: {
        ...rest,
        ...(commissionPercent !== undefined ? { defaultCommissionBps: commissionPercent } : {}),
      },
    },
    staffActor(me)
  );
}
