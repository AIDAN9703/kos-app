import type { CaptainStatus } from "@/database/types";
import type { BrokerPanelVM } from "@/features/commissions/commissions.types";
import type { NotEarning } from "@/features/commissions/domain/broker-rates";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { WhyNotMailed } from "@/features/marketing/domain/mailable";
import type { WhyNotTexted } from "@/features/marketing/domain/textable";
import type { UpcomingJob } from "@/features/profiles/upcoming-jobs";
import type { BoardRow } from "@/features/trips/board.types";
import type { AdminUserAccount } from "@/features/users/user.types";
import type { TripStage } from "@/shared/domain/values";
import type { PeoplePill, PersonListRow, PersonRole, TripEmailLag } from "./domain/people";
import type { PersonLead } from "./queries/people.reads";

/** View models for the Directory pages (client-safe). */

/** How an owner is paid, as the Owners pill says it. */
export type PaidBy = "DIRECT_DEPOSIT" | "ZELLE" | "NOT_SET";

/**
 * Whether trips can use a captain's license: no expiry on file and a run-out
 * license both block assigning them (captain-checks.ts); `soon` is within 60 days.
 */
export type LicenseStatus = "missing" | "expired" | "soon" | "ok";

/** A row of the list, with the numbers its pill shows. */
export interface PeopleListItem extends PersonListRow {
  guest?: { trips: number; bookedCents: number; lastTripAt: Date | null };
  ownerInfo?: {
    boats: number;
    /** How they're paid; null for a viewer without payout:view (the column isn't shown). */
    paidBy: PaidBy | null;
    owedNowCents: number;
    /** An invite to its team is open: what the People column says while nobody has joined. */
    invited: boolean;
    /** The people on its team by name, owners before managers (the People column). */
    people: string[];
  };
  crewInfo?: {
    captain: boolean;
    nextTripAt: Date | null;
    tripsThisMonth: number;
    /** A captain's license: the day it runs out ("2027-03-31"), and whether trips can use it. */
    licenseExpiry: string | null;
    license: LicenseStatus;
  };
  /** The rate, owed and paid are null for a viewer without commission:view-all (brokerInfoFor). */
  brokerInfo?: {
    commissionBps: number | null;
    /** Why the record earns nothing (the team's, no login, an admin's), or null: it earns. */
    notEarning: NotEarning | null;
    owedCents: number | null;
    paidThisYearCents: number | null;
  };
}

export interface PeopleListVM {
  pill: PeoplePill | null;
  rows: PeopleListItem[];
  total: number;
  page: number;
  pageSize: number;
  now: Date;
  /**
   * The money columns the viewer may see: Owners' Owed now (payout:view),
   * Brokers' Rate, Owed and Paid this year (commission:view-all).
   */
  money: { payouts: boolean; commissions: boolean };
}

/** The customer side of a person: their contact details, consent and where they came from. */
export interface PersonCustomer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  relayEmail: string | null;
  company: string | null;
  socialHandle: string | null;
  notes: string | null;
  source: string;
  marketingConsentAt: Date | null;
  marketingConsentSource: string | null;
  marketingUnsubscribedAt: Date | null;
  /** Why they get no marketing email (whyNotMailed), or null when they do. */
  marketingWhyNot: WhyNotMailed | null;
  /** Offers by text (rule 14.9): only once they said yes to them, for the number on file. */
  marketingSmsConsentAt: Date | null;
  marketingSmsConsentSource: string | null;
  /** Why they get none (whyNotTextedSql), or null when they do. */
  marketingSmsWhyNot: WhyNotTexted | null;
  /** Trip texts (rule 14.1). */
  smsConsentAt: Date | null;
  smsConsentSource: string | null;
  smsOptedOutAt: Date | null;
  createdAt: Date;
  /**
   * Whose client they are (rule 13.3): their broker's record, null for KOS's
   * guest. `working`: the broker takes work now (an active outside broker who
   * signs in), so their new trips and leads go to them; else to the team.
   */
  broker: { id: string; name: string; working: boolean } | null;
}

/**
 * A broker's record, as Details shows it for one with no login. Their rate,
 * Zelle, what they're owed and their clients are the Broker panel's
 * (PersonPageVM brokerPanel).
 */
export interface PersonBroker {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  createdAt: Date;
}

/** A trip a captain or crew member is on. */
export interface PersonCrewTrip {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  as: "captain" | "crew";
}

/** An open trip assigned to a broker, as their Deactivate dialog lists it. */
export interface PersonOpenTrip {
  tripId: string;
  tripRef: string;
  customerName: string;
  /** Its first boat's day, as the Stop dialog says a day (dayWords); null with no boat on it. */
  day: string | null;
}

/** A captain's details on their page (PORTALS 9.7, schema review 4.1), edited row by row. */
export interface PersonCaptain {
  status: CaptainStatus;
  licenseType: string | null;
  licenseNumber: string | null;
  /** The day it runs out ("2027-03-31"), on KOS's home clock. */
  licenseExpiry: string | null;
  license: LicenseStatus;
  /** The old yes/no box, for a captain whose license type isn't written down. */
  uscg: boolean;
  maxPassengers: number | null;
  /** What KOS usually pays them for a trip; null when not set, or when `tripCost` is "hidden". */
  defaultTripCostCents: number | null;
  /**
   * The usual trip cost is KOS's economics: "hidden" for a viewer without
   * trip:view-economics (not shown), "read" for one who sees it but may not
   * change it, "edit" with trip:edit and trip:view-economics (setTripCosts' rule).
   */
  tripCost: "hidden" | "read" | "edit";
  notes: string | null;
}

/** Everything the person page shows; each block only when it applies. */
export interface PersonPageVM {
  /** The canonical id: the customer's, else the user's, else the broker's. */
  id: string;
  kind: "customer" | "user" | "broker";
  name: string;
  firstName: string;
  initials: string;
  image: string | null;
  roles: PersonRole[];
  deactivated: boolean;
  email: string | null;
  phone: string | null;
  hasLogin: boolean;
  /** Only an address on the mailing list so far (isListOnly): the Directory doesn't list them yet. */
  listOnly: boolean;
  customer: PersonCustomer | null;
  /**
   * A guest whose login has a real address (not a relay or stand-in): their
   * email follows the login's once it's confirmed (SCHEMA-REVIEW 4.5), so
   * Details' Email row is the login's.
   */
  emailFollowsLogin: boolean;
  /** Set while such a guest's trip emails still go to another address, and why. */
  tripEmailLag: TripEmailLag | null;
  account: AdminUserAccount | null;
  broker: PersonBroker | null;
  /**
   * The Broker panel (loadBrokerPanel), and the Clients tab when it has
   * clients: an outside broker who signs in, a record that can't earn, or a
   * former broker still owed something or paid this year. Null: no panel.
   */
  brokerPanel: BrokerPanelVM | null;
  /** Their trips as the guest, newest first, and how many there are in all. */
  trips: BoardRow[];
  tripsTotal: number;
  /** Their leads that didn't become a trip (a converted one is its trip, already listed). */
  leads: PersonLead[];
  /**
   * Staff: open trips assigned to them that aren't their own trips (those
   * are in Trips already), soonest first, and how many are assigned in all.
   */
  assigned: { rows: BoardRow[]; total: number } | null;
  /**
   * A broker login: their open trips, soonest first, and how many in all.
   * They stay assigned to them when they're deactivated, so the Deactivate
   * dialog lists them (reassigning is the team's). Null for anyone else.
   */
  brokerOpenTrips: { trips: PersonOpenTrip[]; total: number } | null;
  /** Captains and crew: their trips in the next 30 days. */
  crewWork: { trips: PersonCrewTrip[] } | null;
  /**
   * The trips ⋯ Stop being a captain / Stop being crew would take them off
   * (listUpcomingJobBoats): null for a job they don't hold.
   */
  jobs: { captain: UpcomingJob[] | null; crew: UpcomingJob[] | null };
  /** A captain's profile, when they're a captain. */
  captain: PersonCaptain | null;
  /** Crew's staff notes, when they're crew. */
  crew: { notes: string | null } | null;
  owners: AdminUserAccount["owners"];
  timeline: TimelineItem[];
  stripeHref: string | null;
  /** The brokers a super admin may move a guest to (moveClient), by name; empty for anyone else. */
  brokerChoices: { id: string; name: string }[];
  can: {
    /** Move a guest to another broker, or unlink them (commission:manage, super admins). */
    moveClient: boolean;
    /** Take a guest off marketing email when they ask (the team's customer:edit). */
    unsubscribe: boolean;
    /**
     * Their login's email, phone and name, a password email, deactivating and
     * deleting: someone else's staff or broker login only for a super admin,
     * and the login of someone on an owner's team only with owner:members
     * (admins and super admins).
     */
    editLogin: boolean;
    /**
     * The email their login signs in with: editLogin and user:set-email, never
     * your own login (Account settings changes it, with a code).
     */
    editLoginEmail: boolean;
    /** Deactivate and reactivate their login: editLogin and user:ban. */
    deactivate: boolean;
    /**
     * Make a captain, Make crew, and Stop being a captain or crew (CREW_JOBS:
     * admins, super admins and Operations). Admins and super admins on any
     * login, their own included; Operations not on their own login, a staff
     * or broker one, or one on an owner's team (crewJobsLockedFor).
     */
    crewJobs: boolean;
    /**
     * Their Access row (team:manage): Broker on or off, "Add to
     * workspace", or "Change access" for a workspace member.
     */
    setRoles: boolean;
    editCommission: boolean;
    /** It's the viewer's own login: no deactivate or delete, and your own email's note. */
    isSelf: boolean;
    /**
     * The page's one Delete, only when nothing keeps them: a guest record
     * (with its login, when it has one: the team's, a broker's client a super
     * admin's), a login with no guest record (its empty broker record goes
     * too), or a broker record with no login (a super admin's). Someone else's
     * staff or broker login is a super admin's, and never your own.
     */
    delete: boolean;
    /**
     * When Delete isn't offered only because of something someone can lift
     * (their place on an owner's team, or a broker's client for an admin):
     * the sentence the ⋯ menu says in its place. Null otherwise.
     */
    deleteBlockedBy: string | null;
    /** Deactivate or reactivate a broker record with no login (commission:manage, super admins). */
    deactivateRecord: boolean;
  };
}

/** What a person page request comes to: a page, or the person's one home. */
export type PersonPageResult = { redirect: string } | { page: PersonPageVM };

/** Who Add person may add besides guests, owners, captains and crew: a super admin's. */
export interface AddPersonChoices {
  /** A broker: their login, broker record and rate (team:manage and commission:manage). */
  broker: boolean;
}

/** An owner's boat on an upcoming trip that waits for their OK (PORTALS 9.7, Waiting on them). */
export interface OwnerWaitingRow {
  tripId: string;
  tripRef: string;
  tripBoatId: string;
  stage: TripStage;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  guestCount: number;
  occasion: string | null;
  /** "Asked 40 min ago · answer by Fri 2:15 PM", "No answer by 6:00 PM" (ownerLineWords). */
  status: string;
  /** Past its deadline, or short notice: the status reads amber. */
  late: boolean;
  /** A fresh link can go (canAskAgain). */
  canAskAgain: boolean;
  fleet: boolean;
}

/** What the owner face adds to the owner's record: who's waiting on them, and their timeline. */
export interface OwnerFaceExtras {
  waiting: OwnerWaitingRow[];
  timeline: TimelineItem[];
}
