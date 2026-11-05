import type { CaptainStatus } from "@/database/types";
import type { NotEarning } from "@/features/commissions/domain/broker-rates";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { BoardRow } from "@/features/trips/board.types";
import type { AdminUserAccount } from "@/features/users/user.types";
import type { InquiryStatus, TripStage } from "@/shared/domain/values";
import type { PeoplePill, PersonListRow, PersonRole, TripEmailLag } from "./domain/people";

/** View models for the People pages (client-safe). */

/** How an owner is paid, as the Owners pill says it. */
export type PaidBy = "DIRECT_DEPOSIT" | "ZELLE" | "NOT_SET";

/** Whether anyone uses the owner portal: joined, invited, or nobody yet. */
export type PortalUse = "USING" | "INVITED" | "NONE";

/** A row of the list, with the numbers its pill shows. */
export interface PeopleListItem extends PersonListRow {
  guest?: { trips: number; bookedCents: number; lastTripAt: Date | null };
  ownerInfo?: {
    boats: number;
    paidBy: PaidBy;
    owedNowCents: number;
    portal: PortalUse;
    /** The people on its team by name, owners before managers (the People column). */
    people: string[];
  };
  crewInfo?: {
    captain: boolean;
    crew: boolean;
    nextTripAt: Date | null;
    tripsThisMonth: number;
    licenseExpiresAt: Date | null;
  };
  brokerInfo?: {
    isTeam: boolean;
    commissionBps: number | null;
    /** Why the record earns nothing (the team's, no login, an admin's), or null: it earns. */
    notEarning: NotEarning | null;
    owedCents: number;
    paidThisYearCents: number;
  };
  staffInfo?: {
    openLeads: number;
    openTrips: number;
  };
}

export interface PeopleListVM {
  pill: PeoplePill | null;
  rows: PeopleListItem[];
  total: number;
  page: number;
  pageSize: number;
  now: Date;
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
  stripeCustomerId: string | null;
  marketingConsentAt: Date | null;
  marketingConsentSource: string | null;
  marketingUnsubscribedAt: Date | null;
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

/** A broker's record and their commissions. */
export interface PersonBroker {
  id: string;
  /** No login: the record's own name and contact are edited here. */
  recordOnly: boolean;
  name: string;
  email: string | null;
  phone: string | null;
  isTeam: boolean;
  commissionBps: number | null;
  zelleContact: string | null;
  isActive: boolean;
  notes: string | null;
  owedCents: number;
  paidThisYearCents: number;
  createdAt: Date;
}

/** A lead on a person's page that hasn't become a trip: it's a row of their Trips. */
export interface PersonLeadRow {
  id: string;
  status: InquiryStatus;
  channel: string;
  message: string | null;
  preferredDate: string | null;
  boatName: string | null;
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

/** A captain's details on their page (PORTALS 9.7, schema review 4.1), edited row by row. */
export interface PersonCaptain {
  status: CaptainStatus;
  licenseType: string | null;
  licenseNumber: string | null;
  /** The day it runs out ("2027-03-31"), on KOS's home clock. */
  licenseExpiry: string | null;
  /**
   * Whether trips can use them: no expiry on file and a run-out license both
   * block assigning them (captain-checks.ts); `soon` is within 60 days.
   */
  license: "missing" | "expired" | "soon" | "ok";
  /** The old yes/no box, for a captain whose license type isn't written down. */
  uscg: boolean;
  maxPassengers: number | null;
  defaultTripCostCents: number | null;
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
  /** Their trips as the guest, newest first, and how many there are in all. */
  trips: BoardRow[];
  tripsTotal: number;
  /** Their leads that didn't become a trip (a converted one is its trip, already listed). */
  leads: PersonLeadRow[];
  /**
   * Staff: open trips assigned to them that aren't their own trips (those
   * are in Trips already), soonest first, and how many are assigned in all.
   */
  assigned: { rows: BoardRow[]; total: number } | null;
  /** Captains and crew: their trips in the next 30 days. */
  crewWork: { trips: PersonCrewTrip[] } | null;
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
    editCustomer: boolean;
    /** Move a guest to another broker, or unlink them (commission:manage, super admins). */
    moveClient: boolean;
    /**
     * Their login's email, phone and name, a password email, deactivating and
     * deleting: someone else's staff or broker login only for a super admin.
     */
    editLogin: boolean;
    /** A captain's details (user:update), a staff member's too: they don't change the login. */
    editCaptain: boolean;
    /** Their Access row (team:manage). */
    setRoles: boolean;
    editCommission: boolean;
    /** It's the viewer's own login: no deactivate or delete. */
    isSelf: boolean;
  };
}

/** What a person page request comes to: a page, or the person's one home. */
export type PersonPageResult = { redirect: string } | { page: PersonPageVM };

/** Who Add person may add besides guests, owners, captains and crew: a super admin's. */
export interface AddPersonChoices {
  /** A login with admin, super admin or broker access (team:manage). */
  staff: boolean;
  /** A broker record with their rate (commission:manage). */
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
