/**
 * What an edit to a broker changed (their person page), for their timeline
 * (broker.changed): the rate, their Zelle, their contact (a broker with no
 * login), notes, and a record with no login deactivated or reactivated.
 * Fields the edit left alone, or set to what they already were, aren't
 * changes. Pure.
 */

export interface BrokerFields {
  name: string;
  email: string | null;
  phone: string | null;
  defaultCommissionBps: number | null;
  zelleContact: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface BrokerChange {
  before: Partial<BrokerFields>;
  after: Partial<BrokerFields>;
  summary: string;
}

const FIELD_ORDER = [
  "isActive",
  "defaultCommissionBps",
  "zelleContact",
  "name",
  "email",
  "phone",
  "notes",
] as const;

/** A rate in basis points as the person page shows it: "12%", "12.5%". */
export function rateWords(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}

/** "rate 10% → 12.5%", "rate set to 10%", "rate cleared (was 10%)". */
function rateChange(was: number | null, now: number | null | undefined): string {
  if (now == null) return was == null ? "rate cleared" : `rate cleared (was ${rateWords(was)})`;
  return was == null ? `rate set to ${rateWords(now)}` : `rate ${rateWords(was)} → ${rateWords(now)}`;
}

/** "Zelle set", "Zelle changed", "Zelle cleared". */
function zelleChange(was: string | null, now: string | null | undefined): string {
  if (now == null) return "Zelle cleared";
  return was == null ? "Zelle set" : "Zelle changed";
}

function part(field: (typeof FIELD_ORDER)[number], before: BrokerFields, after: Partial<BrokerFields>): string {
  switch (field) {
    case "isActive":
      return after.isActive ? "reactivated" : "deactivated";
    case "defaultCommissionBps":
      return rateChange(before.defaultCommissionBps, after.defaultCommissionBps);
    case "zelleContact":
      return zelleChange(before.zelleContact, after.zelleContact);
    case "name":
      return "name";
    case "email":
      return "email";
    case "phone":
      return "phone";
    case "notes":
      return "notes";
  }
}

/** The changes from `before` to `before` + `patch`, or null when nothing changed. */
export function brokerChanges(before: BrokerFields, patch: Partial<BrokerFields>): BrokerChange | null {
  const changed = FIELD_ORDER.filter((k) => patch[k] !== undefined && patch[k] !== before[k]);
  if (changed.length === 0) return null;
  const was: Partial<BrokerFields> = {};
  const now: Partial<BrokerFields> = {};
  for (const k of changed) {
    Object.assign(was, { [k]: before[k] });
    Object.assign(now, { [k]: patch[k] });
  }
  const contact = changed.filter((k) => k === "name" || k === "email" || k === "phone");
  const parts = [
    ...changed
      .filter((k) => k === "isActive" || k === "defaultCommissionBps" || k === "zelleContact")
      .map((k) => part(k, before, now)),
    ...(contact.length > 0 ? [`contact (${contact.map((k) => part(k, before, now)).join(", ")})`] : []),
    ...(changed.includes("notes") ? ["notes"] : []),
  ];
  return { before: was, after: now, summary: `Broker changed on ${before.name}: ${parts.join(", ")}` };
}
