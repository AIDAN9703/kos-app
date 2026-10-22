import type { customers } from "@/database/schema";

export type CustomerRow = typeof customers.$inferSelect;
export type NewCustomer = typeof customers.$inferInsert;

/** Contact details as someone gave them, before they are matched to a customer. */
export interface ContactInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  /** A marketplace relay address: stored, never matched on. */
  relayEmail?: string | null;
  socialHandle?: string | null;
  company?: string | null;
  /** Where the contact came from: 'booking', 'inquiry', 'staff', 'import:<list>', … */
  source: string;
}

/** An existing customer, or the details to find or create one. */
export type CustomerRef = { customerId: string } | ContactInput;

/** A customer in a picker (the trip composer, search). */
export interface CustomerOption {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}
