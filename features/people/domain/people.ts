import { mailableEmail, personInitials } from "@/shared/lib/utils/people-display";

/**
 * The Directory (PORTALS 9.6, once People): everyone KOS deals with. The union
 * read (queries/people.reads.ts) finds the rows and works out each row's
 * facts in SQL; these rules turn the facts into what the list and the person
 * page show, and decide which id is a person's one home (PORTALS 3.4).
 */

/**
 * The chips a person can carry (PORTALS 2.2), in the order they show. A
 * super admin is an admin too, with the one chip: Super admin. Operations,
 * Finance and Marketing are the staff's department roles.
 */
const PERSON_ROLES = [
  "superadmin",
  "admin",
  "ops",
  "finance",
  "marketing",
  "broker",
  "owner",
  "captain",
  "crew",
  "guest",
] as const;
export type PersonRole = (typeof PERSON_ROLES)[number];

export const PERSON_ROLE_LABELS: Record<PersonRole, string> = {
  superadmin: "Super admin",
  admin: "Admin",
  ops: "Operations",
  finance: "Finance",
  marketing: "Marketing",
  broker: "Broker",
  owner: "Owner",
  captain: "Captain",
  crew: "Crew",
  guest: "Guest",
};

/**
 * The pills under the Directory title (?role=); none is Everyone. KOS's own
 * staff have no pill: the team is Settings > Workspace members (an old ?role=staff link
 * goes there).
 */
export const PEOPLE_PILLS = ["guest", "owner", "crew", "broker"] as const;
export type PeoplePill = (typeof PEOPLE_PILLS)[number];

export const PEOPLE_PILL_LABELS: Record<PeoplePill, string> = {
  guest: "Guests",
  owner: "Owners",
  crew: "Crew",
  broker: "Brokers",
};

/** The toggles beside the pills. */
export const PEOPLE_FILTERS = ["emailOk", "textsOk", "hasLogin", "deactivated"] as const;
export type PeopleFilter = (typeof PEOPLE_FILTERS)[number];

export const PEOPLE_FILTER_LABELS: Record<PeopleFilter, string> = {
  emailOk: "Marketing email OK",
  textsOk: "Texts OK",
  hasLogin: "Has a login",
  deactivated: "Deactivated",
};

/**
 * The filters that mean something on each pill (none = Everyone). Consent
 * is a guest's; owner records have no login; every captain, crew member
 * and broker listed signs in, so "Has a login" would match them all.
 */
export function peopleFiltersFor(pill: PeoplePill | null): readonly PeopleFilter[] {
  switch (pill) {
    case "owner":
      return [];
    case "crew":
    case "broker":
      return ["deactivated"];
    default:
      return PEOPLE_FILTERS;
  }
}

/**
 * What a row is:
 * - `customer`: a customer, with its login when it has one
 * - `login`: a login with no customer (staff, captains, sign-ups who never verified)
 * - `broker`: a broker record with no login
 * - `owner`: an owner record (a person or a business), the owner face
 */
export type PersonKind = "customer" | "login" | "broker" | "owner";

/** One row as the union read returns it. */
export interface PersonFacts {
  kind: PersonKind;
  /** The row's own id: the customer's, the user's, the broker's or the owner's. */
  id: string;
  customerId: string | null;
  userId: string | null;
  brokerId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  image: string | null;
  deactivated: boolean;
  superadmin: boolean;
  /** The admin role, without super admin. */
  admin: boolean;
  ops: boolean;
  finance: boolean;
  marketing: boolean;
  broker: boolean;
  /** In an owner (not KOS fleet), or the owner record itself. */
  owner: boolean;
  captain: boolean;
  crew: boolean;
  guest: boolean;
  /** KOS fleet, the owner record for KOS's own boats. */
  isHouse: boolean;
  lastActivityAt: Date | null;
}

/** A row of the Directory list, ready to show. */
export interface PersonListRow {
  kind: PersonKind;
  id: string;
  /** The person page, or the owner face for owner records. */
  href: string;
  name: string;
  initials: string;
  /** Null for a stand-in login address too, which mails nowhere. */
  email: string | null;
  phone: string | null;
  image: string | null;
  roles: PersonRole[];
  deactivated: boolean;
  /** A broker record nobody signs in with. */
  noLogin: boolean;
  /** KOS fleet: the owner whose money KOS keeps. */
  keptByKos: boolean;
  /** The ids behind the row, for the per-pill numbers. */
  customerId: string | null;
  userId: string | null;
  brokerId: string | null;
  lastActivityAt: Date | null;
}

/** The chips a row's facts give, in PERSON_ROLES order. */
export function personRoles(f: Pick<PersonFacts, PersonRole>): PersonRole[] {
  return PERSON_ROLES.filter((role) => f[role]);
}

/** What decides one person's chips on their page: the same rules the union read applies. */
export interface PersonRoleFacts {
  /** Their login's roles (user.role), when they have one. */
  userRoles: readonly string[];
  /** A broker record nobody signs in with. */
  brokerRecordOnly: boolean;
  /** In an owner other than KOS fleet. */
  ownerMember: boolean;
  hasCustomer: boolean;
  /** Trips or leads as the customer. */
  dealings: boolean;
  /** Only an address on the mailing list so far (isListOnly): not a guest yet. */
  listOnly: boolean;
}

/**
 * A person's chips: Super admin or Admin for those roles, Operations,
 * Finance or Marketing for theirs, Broker for the broker role or a broker
 * record, Owner for a place in an owner, Captain and Crew for theirs, and
 * Guest for a customer with trips or leads, or anyone with nothing else but
 * someone who is only on the mailing list, who has no chip.
 */
export function rolesOfPerson(f: PersonRoleFacts): PersonRole[] {
  const has = (role: string) => f.userRoles.includes(role);
  const superadmin = has("superadmin");
  const admin = has("admin") && !superadmin;
  const ops = has("ops");
  const finance = has("finance");
  const marketing = has("marketing");
  const broker = has("broker") || f.brokerRecordOnly;
  const captain = has("captain");
  const crew = has("crew");
  const owner = f.ownerMember;
  const other =
    superadmin || admin || ops || finance || marketing || broker || captain || crew || owner;
  const guest = !f.brokerRecordOnly && !f.listOnly && ((f.hasCustomer && f.dealings) || !other);
  return personRoles({
    superadmin,
    admin,
    ops,
    finance,
    marketing,
    broker,
    owner,
    captain,
    crew,
    guest,
  });
}

/**
 * The union read's row, as the list shows it. A blank name falls back to the
 * email, then "No name"; a stand-in login address is no email, here or in
 * the Email column.
 */
export function toPersonListRow(f: PersonFacts): PersonListRow {
  const email = mailableEmail(f.email);
  const name = f.name.trim() || email?.trim() || "No name";
  return {
    kind: f.kind,
    id: f.id,
    href: canonicalHref(f),
    name,
    initials: personInitials(name),
    email,
    phone: f.phone,
    image: f.image,
    roles: personRoles(f),
    deactivated: f.deactivated,
    noLogin: f.kind === "broker",
    keptByKos: f.kind === "owner" && f.isHouse,
    customerId: f.customerId,
    userId: f.userId,
    brokerId: f.brokerId,
    lastActivityAt: f.lastActivityAt,
  };
}

// ── The canonical person (PORTALS 3.4) ──────────────────────────────────────

/** What an id from a link matched: at most one of each, since ids are uuids. */
export interface PersonIdLookup {
  customer: { id: string } | null;
  user: { id: string; customerId: string | null } | null;
  broker: { id: string; userId: string | null; userCustomerId: string | null } | null;
  owner: { id: string } | null;
}

type CanonicalPerson =
  | { kind: "customer" | "user" | "broker"; id: string; redirect: boolean }
  | { kind: "owner"; id: string; redirect: true };

/**
 * A person's one home: their customer id when they have one, otherwise their
 * user id, otherwise their broker id. A user id or a broker id that belongs
 * to someone with a customer redirects there; an owner record's id goes to
 * the owner face. Null when the id is nobody.
 */
export function resolveCanonicalPerson(id: string, found: PersonIdLookup): CanonicalPerson | null {
  if (found.customer)
    return { kind: "customer", id: found.customer.id, redirect: found.customer.id !== id };
  if (found.user) {
    if (found.user.customerId)
      return { kind: "customer", id: found.user.customerId, redirect: true };
    return { kind: "user", id: found.user.id, redirect: found.user.id !== id };
  }
  if (found.broker) {
    if (found.broker.userCustomerId) {
      return { kind: "customer", id: found.broker.userCustomerId, redirect: true };
    }
    if (found.broker.userId) return { kind: "user", id: found.broker.userId, redirect: true };
    return { kind: "broker", id: found.broker.id, redirect: found.broker.id !== id };
  }
  if (found.owner) return { kind: "owner", id: found.owner.id, redirect: true };
  return null;
}

/**
 * Where a canonical person lives, and where their row of the list opens:
 * owner records on the owner face, everyone else on their person page.
 */
export function canonicalHref(p: {
  kind: PersonKind | CanonicalPerson["kind"];
  id: string;
}): string {
  return p.kind === "owner" ? `/admin/directory/owners/${p.id}` : `/admin/directory/${p.id}`;
}

// ── A guest's trip email ────────────────────────────────────────────────────

/**
 * Where a guest's trip emails go while that isn't their login's email
 * (SCHEMA-REVIEW 4.5), and until when: they confirm the login's (an admin's
 * edit), their next sign-in (it copies a confirmed one), or staff sort it out
 * (another customer already has the address, so nothing is copied).
 */
export interface TripEmailLag {
  to: string | null;
  until: "confirmed" | "signed-in" | "sorted-out";
}

/** The Email row's amber line: "Trip emails go to old@example.com until they confirm this one." */
export function tripEmailLagWords(lag: TripEmailLag): string {
  const where = lag.to ? `Trip emails go to ${lag.to}` : "Trip emails have no address";
  switch (lag.until) {
    case "confirmed":
      return `${where} until they confirm this one.`;
    case "signed-in":
      return `${where} until they next sign in.`;
    case "sorted-out":
      return `${where}: another guest record has this one.`;
  }
}

/**
 * A guest's Broker row (rule 13.3): "KOS" for KOS's own guest, else "Client
 * of <broker>", with a note while that broker can't take work (retired, or
 * their login is gone or deactivated): their new trips and leads come to
 * KOS until then.
 */
export function clientBrokerWords(broker: { name: string; working: boolean } | null): {
  value: string;
  note: string | null;
} {
  if (!broker) return { value: "KOS", note: null };
  return {
    value: `Client of ${broker.name}`,
    note: broker.working
      ? null
      : `${broker.name} can't take work now, so their new trips and leads come to KOS.`,
  };
}
