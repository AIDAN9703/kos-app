import type { ActorKind } from "@/shared/domain/values";

/**
 * The timeline's Auto and Owner chips (PORTALS 9.3, 10.2): what the app did
 * on its own, and what the owner did, told apart from what staff did. Pure.
 */
export type TimelineChip = "AUTO" | "OWNER";

export const TIMELINE_CHIP_LABELS: Record<TimelineChip, string> = { AUTO: "Auto", OWNER: "Owner" };

/** Events written by the jobs, the system or Stripe's webhook. */
const AUTO_ACTORS: readonly ActorKind[] = ["CRON", "SYSTEM", "STRIPE"];

/**
 * Messages only automation sends: the jobs' reminders and notices, Stripe's
 * payment news, a form's "we got it", and team alerts. A message staff sent
 * by pressing something (a quote, a reply, a receipt they recorded) has no
 * chip: the staff event beside it says who.
 */
const AUTO_TEMPLATES: ReadonlySet<string> = new Set([
  "guest.inquiry_received",
  "guest.request_received",
  "guest.payment_clearing",
  "guest.payment_failed",
  "guest.balance_reminder",
  "guest.balance_due",
  "guest.trip_details",
  "guest.thank_you",
  "owner.confirm_reminder",
  "owner.date_released",
  "owner.paid",
  "owner.monthly_statement",
  "owner.insurance_expiring",
  "captain.trip_tomorrow",
  "team.alert",
]);

/** An event's chip by who acted; a message's by its template. Null: staff (or a guest) did it. */
export function timelineChip(item: {
  kind: "event" | "message";
  type: string;
  actorKind?: ActorKind;
}): TimelineChip | null {
  if (item.kind === "message") return AUTO_TEMPLATES.has(item.type) ? "AUTO" : null;
  if (item.actorKind === "OWNER") return "OWNER";
  return item.actorKind && AUTO_ACTORS.includes(item.actorKind) ? "AUTO" : null;
}

/** The name beside a line's time; null for the jobs and the system, whose Auto chip says it. */
export function timelineActorName(
  item: { actorName: string | null; actorKind?: ActorKind },
  chip: TimelineChip | null
): string | null {
  if (chip === "AUTO" && (item.actorKind === "CRON" || item.actorKind === "SYSTEM")) return null;
  return item.actorName;
}
