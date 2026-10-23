import type { AttentionItem } from "@/features/reports/queries/dashboard.reads";

/**
 * How a Needs attention line reads, wherever it's listed (the desk, the
 * bell): its area, how urgent it is, and its label split into the kind and
 * what it's about. Pure and client-safe; the door counts urgent lines with it
 * too, so the bell's badge and the list agree.
 */

export type AttentionGroup = "money" | "trips" | "inquiries" | "fleet";

/** 3 = now, 2 = within a few days, 1 = when there's time. */
export type AttentionSeverity = 1 | 2 | 3;

const GROUPS: Record<AttentionItem["flag"], AttentionGroup> = {
  PAID_NOT_RESERVED: "money",
  REFUND_DUE: "money",
  BALANCE_OVERDUE: "money",
  REFUND_NEEDS_REVIEW: "money",
  DISPUTE_OPEN: "money",
  PAYMENT_ON_CLOSED_TRIP: "money",
  OWNER_PAY_MISSING: "money",
  OWNER_PAY_DECISION: "money",
  PAYOUT_PROBLEM: "money",
  NOT_CONFIRMED_SOON: "trips",
  HOLD_EXPIRING: "trips",
  IMPORT_CLASH: "trips",
  INQUIRY_REPLY_DUE: "inquiries",
  INSURANCE_EXPIRING: "fleet",
};

export const ATTENTION_GROUP_LABELS: Record<AttentionGroup, string> = {
  money: "Money",
  trips: "Trips",
  inquiries: "Inquiries",
  fleet: "Fleet",
};

/** Money that landed in the wrong place, a fight over a charge, a clash: always now. */
const ALWAYS_NOW = new Set<AttentionItem["flag"]>([
  "PAID_NOT_RESERVED",
  "REFUND_DUE",
  "DISPUTE_OPEN",
  "PAYMENT_ON_CLOSED_TRIP",
  "IMPORT_CLASH",
  "PAYOUT_PROBLEM",
]);

/** "Soon" is this close to the moment a line is about. */
const SOON_MS = 3 * 86_400_000;

export function attentionGroup(flag: AttentionItem["flag"]): AttentionGroup {
  return GROUPS[flag];
}

/** Now when it's past its moment (or always urgent), soon within three days, else later. */
export function attentionSeverity(item: Pick<AttentionItem, "flag" | "at">, now: Date): AttentionSeverity {
  if (ALWAYS_NOW.has(item.flag)) return 3;
  const left = item.at.getTime() - now.getTime();
  if (left <= 0) return 3;
  return left <= SOON_MS ? 2 : 1;
}

/** "Balance overdue: Maria Lopez, KOS-1042" → kind "Balance overdue", subject "Maria Lopez, KOS-1042". */
export function splitAttentionLabel(label: string): { kind: string; subject: string } {
  const at = label.indexOf(": ");
  if (at === -1) return { kind: label, subject: "" };
  return { kind: label.slice(0, at), subject: label.slice(at + 2) };
}

/** "in 3h", "2d ago", "now": how far the line's moment is from now. */
export function relativeTo(at: Date, now: Date): string {
  const diff = at.getTime() - now.getTime();
  const minutes = Math.round(Math.abs(diff) / 60_000);
  if (minutes < 1) return "now";
  const span =
    minutes < 60 ? `${minutes}m` : minutes < 48 * 60 ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / 1440)}d`;
  return diff > 0 ? `in ${span}` : `${span} ago`;
}
