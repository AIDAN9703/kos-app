import type { TeamAccess } from "@/features/users/user-roles.constants";
import type { TeamStatus } from "./domain/team";

/** View models for Settings > Workspace members (client-safe). */

/** One workspace member's login, as its row and its Manage sheet show it. */
export interface TeamMember {
  userId: string;
  name: string;
  firstName: string;
  email: string;
  phone: string | null;
  access: TeamAccess;
  /** An older login that is a broker too: any change to its level turns Broker off. */
  alsoBroker: boolean;
  status: TeamStatus;
  /**
   * When they joined the team: the latest role change that gave them admin
   * access (joinedTeam), else when the login was made.
   */
  addedAt: Date;
  /** Who gave them access, by name; null when not known (older than the log). */
  addedBy: string | null;
  /** Open trips and leads assigned to them (they take trips: admins, super admins, Operations). */
  openTrips: number;
  openLeads: number;
  takesTrips: boolean;
  /** Withdraw invite is offered (mayWithdrawInvite), only to a manager. */
  canWithdraw: boolean;
  isSelf: boolean;
}

/**
 * An existing login a super admin is giving a team level from its person
 * page (Add to workspace, ?grant=<userId>). `refusal`: why it can't be
 * (a broker, deactivated, already a workspace member), or null.
 */
export interface TeamGrant {
  userId: string;
  name: string;
  email: string;
  /** They have signed in before, so nothing is emailed; else the set-up email goes. */
  signedIn: boolean;
  refusal: string | null;
}

export interface TeamPageVM {
  members: TeamMember[];
  /** Invite, change access, resend, withdraw, deactivate (team:manage, super admins). */
  canManage: boolean;
  meId: string;
  grant: TeamGrant | null;
}

/** What the set-up email did after a grant or an invite: sent, failed, or not needed. */
export type TeamEmail = "sent" | "failed" | "none";

/** What Invite came to (inviteToTeam). */
export type InviteToTeamResult =
  | { outcome: "invited"; userId: string; email: TeamEmail; accessIncomplete: boolean }
  /** The email has a login already: nothing changed; the sheet asks before giving it access. */
  | { outcome: "exists"; userId: string; name: string; signedIn: boolean }
  | { outcome: "granted"; userId: string; name: string; email: TeamEmail };

/** What a change of level came to (setTeamAccess). */
export interface SetTeamAccessResult {
  name: string;
  /** They weren't on the team before: this gave them access. */
  joined: boolean;
  /** No longer a workspace member (No admin access). */
  left: boolean;
  /** An older login that was a broker too: the change turned Broker off (its record retired). */
  brokerOff: boolean;
  email: TeamEmail;
}
