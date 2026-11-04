import "server-only";

import { cache } from "react";

import { db } from "@/database/client";
import { updatePolicySchema } from "@/features/app-settings/app-settings.validation";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import * as settingsUseCases from "@/features/app-settings/use-cases";
import type { Policy } from "@/shared/domain/policy";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";

/**
 * The policy numbers: service fee, deposit, when the balance is due, quote
 * hold, reminders, the owner's answer window and the guest price rounding.
 * Admins read them (settings:view); super admins change them (settings:edit).
 * New numbers apply to new trips: every trip keeps the ones it was priced
 * with.
 */

/** The policy, read once per request. */
const readPolicy = cache(() => getPolicy(db));

/** Settings > Business rules: the policy, and whether the viewer may change it. */
export async function getPolicyForAdmin(): Promise<{ policy: Policy; canEdit: boolean }> {
  const me = await assertCan({ settings: ["view"] });
  return { policy: await readPolicy(), canEdit: can(me, { settings: ["edit"] }) };
}

/** Changes the numbers that are set (a field left out keeps its value). Logged as settings.changed. */
export async function updatePolicy(raw: unknown): Promise<Policy> {
  const patch = parseOrThrow(updatePolicySchema, raw);
  const user = await assertCan({ settings: ["edit"] });
  return runUseCase(settingsUseCases.updatePolicy, patch, staffActor(user));
}
