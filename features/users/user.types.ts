import type { CaptainStatus, CrewStatus, User } from "@/database/types";
import type { TripStage } from "@/shared/domain/values";
import type { Role } from "@/shared/lib/auth/permissions";

/** One row of the admin people list. */
export type UserListItem = Pick<
  User,
  | "id"
  | "email"
  | "firstName"
  | "lastName"
  | "profileImage"
  | "role"
  | "phoneNumber"
  | "emailVerified"
  | "banned"
  | "createdAt"
>;

/** A person in short: id, name, contact and photo. */
export type UserOption = Pick<
  User,
  "id" | "firstName" | "lastName" | "email" | "phoneNumber" | "profileImage" | "username"
>;

/** A trip as listed on a person's page: theirs as the customer, or one they work. */
export interface UserTripRow {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  customerName: string;
  /** The first boat still on it; null when every boat was dropped. */
  boatName: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  timezone: string;
  totalCents: number;
  balanceCents: number;
}

/** The account part of the person page (user.service.ts). */
export interface AdminUserAccount {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  email: string;
  emailVerified: boolean;
  phoneNumber: string | null;
  phoneVerified: boolean;
  profileImage: string | null;
  roles: Role[];
  deactivated: boolean;
  createdAt: Date;
  stripeCustomerId: string | null;
  /** "credential" (email + password), "google", … */
  signInMethods: string[];
  captainStatus: CaptainStatus | null;
  crewStatus: CrewStatus | null;
  /** Owner accounts they belong to (being an owner is membership, not a role). */
  owners: {
    accountId: string;
    accountName: string;
    role: "OWNER" | "MANAGER";
    boatCount: number;
  }[];
  /** Nothing in the records points at them, so they can be deleted outright. */
  canDelete: boolean;
}

/** Their booked trips (Reserved, Confirmed, Completed) as the customer: all of them, not only the listed ones. */
export interface BookedSummary {
  trips: number;
  valueCents: number;
  /** The soonest first-boat start still ahead, and the latest one behind. */
  nextAt: Date | null;
  lastAt: Date | null;
}

/** Everything the admin person page shows. */
export interface AdminUserProfile extends AdminUserAccount {
  /** Their customer record (linked by a verified email), if they have one. */
  customerId: string | null;
  /** Their booked trips, counted and valued by the door. */
  booked: BookedSummary;
  /** Trips they booked as the customer, newest first (the latest few). */
  trips: UserTripRow[];
  /** How many trips they have as the customer, every stage, when there are more than listed. */
  tripsTotal: number;
  /** Open trips assigned to them (staff), soonest first. */
  assignedTrips: UserTripRow[];
  /** How many open trips are assigned to them, when there are more than listed. */
  assignedTotal: number;
}

export interface PaginatedUsersResponse {
  users: UserListItem[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}
