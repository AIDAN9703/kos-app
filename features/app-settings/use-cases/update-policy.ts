import { updatePolicyRow } from "@/features/app-settings/queries/policy.writes";
import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Policy } from "@/shared/domain/policy";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import { formatCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";

type PolicyPatch = Partial<Omit<Policy, "updatedAt">>;
type NumberField = Exclude<keyof PolicyPatch, "mailingAddress">;

const percent = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Each number: its allowed range (the same as app_setting's CHECKs), its name
 * in the change log, and how its value reads.
 */
const NUMBERS: Record<
  NumberField,
  { min: number; max: number; label: string; show: (n: number) => string }
> = {
  serviceFeeBps: { min: 0, max: 2000, label: "Service fee", show: percent },
  depositBps: { min: 0, max: 10000, label: "Deposit", show: percent },
  balanceDueDays: {
    min: 0,
    max: 60,
    label: "Balance due",
    show: (n) => `${plural(n, "day")} before the trip`,
  },
  quoteHoldHours: { min: 1, max: 336, label: "Quote hold", show: (n) => plural(n, "hour") },
  balanceReminderDays: {
    min: 0,
    max: 30,
    label: "Balance reminder",
    show: (n) => `${plural(n, "day")} before it's due`,
  },
  notConfirmedAlertHours: {
    min: 1,
    max: 336,
    label: "Not-confirmed alert",
    show: (n) => `${plural(n, "hour")} before the trip`,
  },
  ownerAnswerHours: {
    min: 2,
    max: 72,
    label: "Owner's answer window",
    show: (n) => plural(n, "hour"),
  },
  brokerMaxDiscountBps: { min: 0, max: 10000, label: "Broker discount limit", show: percent },
  priceRoundingCents: {
    min: 1,
    max: 10000,
    label: "Guest price rounding",
    show: (n) => formatCents(n, { showZeroCents: false }),
  },
};

const MAILING_ADDRESS_MAX = 500;

/**
 * The patch with every field checked: whole numbers inside the table's
 * ranges, and a trimmed mailing address (blank clears it). InvalidFields
 * names each bad field.
 */
function checkedPatch(input: PolicyPatch): PolicyPatch {
  const errors: Record<string, string[]> = {};
  const patch: PolicyPatch = {};
  for (const [field, rule] of Object.entries(NUMBERS) as [
    NumberField,
    (typeof NUMBERS)[NumberField],
  ][]) {
    const value = input[field];
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < rule.min || value > rule.max) {
      errors[field] = [`${rule.label} must be a whole number from ${rule.min} to ${rule.max}.`];
    } else {
      patch[field] = value;
    }
  }
  if (input.mailingAddress !== undefined) {
    const address = input.mailingAddress?.trim() || null;
    if (address && address.length > MAILING_ADDRESS_MAX) {
      errors.mailingAddress = [
        `The mailing address can be at most ${MAILING_ADDRESS_MAX} characters.`,
      ];
    } else {
      patch.mailingAddress = address;
    }
  }
  if (Object.keys(errors).length > 0) throw new InvalidFields(errors);
  return patch;
}

/** "Service fee 3.99% → 4.5%" */
function describeChange(field: keyof PolicyPatch, before: Policy, after: Policy): string {
  if (field === "mailingAddress") {
    return after.mailingAddress ? "Mailing address updated" : "Mailing address removed";
  }
  const rule = NUMBERS[field];
  return `${rule.label} ${rule.show(before[field])} → ${rule.show(after[field])}`;
}

/**
 * Changes the policy numbers (settings:edit, so super admins only). Writes
 * the settings.changed event with what changed, before and after, on the
 * super admin who changed it. A patch that changes nothing writes nothing. New numbers
 * apply to new trips only: every trip keeps the ones it was priced with.
 */
export const updatePolicy: UseCase<PolicyPatch, Policy> = async (ctx, input) => {
  requireActorCan(ctx.actor, { settings: ["edit"] });
  const { actorUserId } = actorFields(ctx.actor);
  if (!actorUserId) throw new AccessDenied("Settings are changed by a signed-in admin.");

  const { before, after } = await updatePolicyRow(ctx.tx, checkedPatch(input), actorUserId);
  const changed = (Object.keys(NUMBERS) as (keyof PolicyPatch)[])
    .concat("mailingAddress")
    .filter((field) => before[field] !== after[field]);
  if (changed.length === 0) return after;

  const pick = (p: Policy) => Object.fromEntries(changed.map((field) => [field, p[field]]));
  await logEvent(ctx, {
    subjectUserId: actorUserId,
    type: EVENT_TYPES.SETTINGS_CHANGED,
    summary: `Settings changed: ${changed.map((f) => describeChange(f, before, after)).join("; ")}`,
    before: pick(before),
    after: pick(after),
  });
  return after;
};
