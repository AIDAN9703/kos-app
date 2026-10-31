import type { CaptainStatus, CrewStatus, User } from "@/database/types";
import type { Role } from "@/shared/lib/auth/permissions";

/** A person in short: id, name, contact and photo. */
export type UserOption = Pick<
  User,
  "id" | "firstName" | "lastName" | "email" | "phoneNumber" | "profileImage" | "username"
>;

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
  /** Two-factor sign-in is set up (TOTP). */
  twoFactorEnabled: boolean;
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
    /** KOS fleet, KOS's own account. */
    isHouse: boolean;
    boatCount: number;
  }[];
  /** Nothing in the records points at them, so they can be deleted outright. */
  canDelete: boolean;
}

/** One detail staff changed on a login (the person page): its old and new value, null for none. */
export interface LoginDetailChange {
  field: "email" | "phone" | "name";
  was: string | null;
  now: string | null;
}
