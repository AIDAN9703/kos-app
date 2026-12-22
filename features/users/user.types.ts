import type { CaptainStatus, CrewStatus } from "@/database/types";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SignInState } from "./sign-in-state";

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
  /** Whether they've signed in yet, and with a password (sign-in-state.ts). */
  signInState: SignInState;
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

/**
 * A login to make (userService.createUser), with the roles it's made with:
 * none for Add person's captain or crew, the level's for a Settings > Workspace members
 * invite (inviteToTeam), broker for Add person > Broker (addBroker).
 */
export interface NewLogin {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string | null;
  roles: Role[];
}

/** One detail staff changed on a login (the person page): its old and new value, null for none. */
export interface LoginDetailChange {
  field: "email" | "phone" | "name";
  was: string | null;
  now: string | null;
}
