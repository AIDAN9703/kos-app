/**
 * Whether a guest record (customer) may be deleted, and if not, the one
 * sentence that says why. Pure: the facts come from guestHistory
 * (customers.reads.ts). Deleting a record takes its own Activity with it
 * (event.customer_id cascades), so anything someone else's history or the
 * mailing list needs keeps it.
 */

export interface GuestHistory {
  /** A trip or a lead of theirs, of any stage or status, hidden ones too. */
  tripsOrLeads: boolean;
  /** An email or text written to them. */
  messages: boolean;
  /** Marketing or SMS consent given, an unsubscribe or a STOP, or a Resend contact. */
  listed: boolean;
  /** Their login is on the team of an owner that isn't KOS's own. */
  ownerTeam: boolean;
  /** Whose client they are: their broker record's name, or null for KOS's guest. */
  clientOf: string | null;
}

/** Why a login on an owner's team (not KOS fleet) isn't deleted: the guest record's and the login's doors both say it. */
export const ON_OWNER_TEAM = "They're on an owner's team: remove them there first.";

/**
 * Null when the record may go, else why it stays (first match). Only a super
 * admin (`mayDeleteClient`: commission:manage, who decides who earns) deletes
 * a broker's client; that sentence comes last, so it's said only when a super
 * admin really could.
 */
export function guestDeleteBlock(
  h: GuestHistory,
  viewer: { mayDeleteClient: boolean }
): string | null {
  if (h.tripsOrLeads) return "They have trips or leads, so their record stays.";
  if (h.messages) return "They've been sent emails or texts, so their record stays.";
  if (h.listed) {
    return "They're on the email or text list (or asked to be taken off it), so their record stays.";
  }
  if (h.ownerTeam) return ON_OWNER_TEAM;
  if (h.clientOf !== null && !viewer.mayDeleteClient) {
    return `They're ${h.clientOf}'s client: a super admin can delete them.`;
  }
  return null;
}

/**
 * The block someone can lift, which the person page says where Delete would
 * be: their place on an owner's team (taken off on the owner page), or a
 * broker's client (a super admin's to delete). Null for anything else, which
 * keeps the record for good.
 */
export function liftableGuestBlock(
  h: GuestHistory,
  viewer: { mayDeleteClient: boolean }
): string | null {
  if (h.tripsOrLeads || h.messages || h.listed) return null;
  return guestDeleteBlock(h, viewer);
}
