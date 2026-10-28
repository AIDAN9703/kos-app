import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";

/**
 * Who an owner's asks and notices go to (PORTALS 7.3, 4.3). The one place
 * this is decided, since whether the contact should follow the main owner
 * once they sign in is still open (BACKLOG, wave 3):
 * - email: the account's Owner and Manager members; with no members, its
 *   contact email
 * - a text: the contact phone, only once the account agreed to texts and
 *   hasn't replied STOP
 * - managers get no pay; Owners and the contact do
 * Pure.
 */

export type OwnerRecipientRole = "OWNER" | "MANAGER" | "CONTACT";

export interface OwnerEmailRecipient {
  address: string;
  /** For the greeting: the first name, else the first word of the name. */
  name: string | null;
  role: OwnerRecipientRole;
  seesPay: boolean;
}

export interface OwnerRecipients {
  emails: OwnerEmailRecipient[];
  /** Where the text goes, or null: no phone, no consent, or a STOP. */
  textTo: string | null;
  /** The contact phone whatever the consent, for staff to call (never texted without consent). */
  callPhone: string | null;
}

export function pickOwnerRecipients(
  members: readonly {
    email: string | null;
    firstName: string | null;
    fullName: string | null;
    role: "OWNER" | "MANAGER";
  }[],
  account: {
    contactEmail: string | null;
    contactPhone: string | null;
    smsConsentAt: Date | null;
    smsOptedOutAt: Date | null;
  }
): OwnerRecipients {
  const byAddress = new Map<string, OwnerEmailRecipient>();
  // Owners first, so a person listed twice keeps the role that sees pay.
  const ordered = [...members].sort((a, b) => (a.role === b.role ? 0 : a.role === "OWNER" ? -1 : 1));
  for (const m of ordered) {
    const address = normalizeEmail(m.email);
    if (!address || byAddress.has(address)) continue;
    const name = m.firstName?.trim() || m.fullName?.trim().split(/\s+/)[0] || null;
    byAddress.set(address, { address, name, role: m.role, seesPay: m.role === "OWNER" });
  }
  if (byAddress.size === 0) {
    const contact = normalizeEmail(account.contactEmail);
    if (contact) byAddress.set(contact, { address: contact, name: null, role: "CONTACT", seesPay: true });
  }
  const callPhone = normalizePhone(account.contactPhone);
  const mayText = account.smsConsentAt !== null && account.smsOptedOutAt === null;
  return {
    emails: [...byAddress.values()].sort((a, b) => (a.address < b.address ? -1 : 1)),
    textTo: mayText ? callPhone : null,
    callPhone,
  };
}
