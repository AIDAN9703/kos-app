/**
 * The team's assign picker (rule 5.2) on the Trips rows, the trip page, the
 * lead page and the composer: who it offers, how a broker reads in it, and
 * when it's read only. A trip or lead goes to an admin, or to the guest's own
 * broker; giving one to a broker or taking it from them moves its
 * commission, so only a super admin does that. Pure and client-safe.
 */

/** Someone a trip or a lead can go to. */
export interface StaffOption {
  userId: string;
  name: string;
  /** The guest's own broker, not an admin: "Broker" beside the name. */
  broker?: boolean;
}

/** Who a trip or a lead is assigned to, on the team's pages. */
export interface AssignedTo {
  userId: string;
  name: string;
  /** A broker, on their own client's work: "Broker" beside the name. Never set in the broker portal. */
  broker: boolean;
}

/** What the picker needs for one trip or lead (getAssignChoices). */
export interface AssignChoices {
  /** The admins, by name. */
  admins: StaffOption[];
  /** The guest's broker while they take work: whom the guest's new work goes to. */
  clientBroker: { userId: string; name: string } | null;
  /** A super admin (commission:manage): may give it to a broker or take it from one. */
  movesBrokers: boolean;
  /** It's assigned to a broker now. */
  assignedBroker: boolean;
}

/** The text tag beside a broker's name (no icon), or null for an admin. */
export function assigneeTag(who: { broker?: boolean } | null): "Broker" | null {
  return who?.broker ? "Broker" : null;
}

/** A name where a tag can't go (a select's option): "Coast Charters · Broker". */
export function staffLabel(s: StaffOption): string {
  const tag = assigneeTag(s);
  return tag ? `${s.name} · ${tag}` : s.name;
}

/**
 * Who the picker offers: the admins, and for a super admin (`movesBrokers`)
 * the guest's own broker too, tagged. A plain admin can't give one to a
 * broker, so they're never offered it.
 */
export function assignOptions(
  admins: readonly StaffOption[],
  clientBroker: { userId: string; name: string } | null,
  movesBrokers: boolean
): StaffOption[] {
  const offered: StaffOption[] = admins.map((a) => ({ userId: a.userId, name: a.name }));
  if (movesBrokers && clientBroker && !offered.some((a) => a.userId === clientBroker.userId)) {
    offered.push({ userId: clientBroker.userId, name: clientBroker.name, broker: true });
  }
  return offered.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Why the viewer can't move it, or null when they can: a broker's trip or
 * lead stays the broker's unless a super admin moves it.
 */
export function assignLock(
  assigned: { broker?: boolean } | null,
  movesBrokers: boolean,
  what: "trip" | "lead"
): string | null {
  return assigned?.broker && !movesBrokers
    ? `Only a super admin can move a broker's ${what}.`
    : null;
}
