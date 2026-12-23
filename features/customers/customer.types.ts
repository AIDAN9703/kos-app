import type { customers } from "@/database/schema";
import type { PaidState } from "@/features/pipeline/domain/row-words";
import type { TripStage } from "@/shared/domain/values";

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
  /** A text can reach them: a phone, agreed to texts, no STOP since (rule 14.1). */
  canText?: boolean;
  /** The team's picker only: their broker, whom their new trips go to (null: KOS's guest). */
  broker?: ClientBrokerOption | null;
  /** The team's picker only: just an address on the mailing list so far, shown last and marked. */
  listOnly?: boolean;
}

/** A guest's broker while they take work (getClientBroker), with their usual rate: for admins. */
export interface ClientBrokerOption {
  userId: string;
  name: string;
  rateBps: number | null;
}

/** A broker's client on their Clients page (/brokers/clients). */
export interface ClientRow {
  customerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  /** Their trips with this broker (assigned to them). */
  trips: number;
  /** Their next trip, or else their latest, with whether the guest has paid (the Trips list's Paid). */
  trip: {
    tripId: string;
    ref: string;
    stage: TripStage;
    boatName: string | null;
    startsAt: Date | null;
    timezone: string;
    paid: PaidState | null;
  } | null;
}

/** The broker's Clients, by name. `canAdd`: their broker record takes clients now (Add client). */
export interface ClientsVM {
  canAdd: boolean;
  clients: ClientRow[];
}
