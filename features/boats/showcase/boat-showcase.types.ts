/** One boat's operating picture for the admin boat page (from boat-showcase.data.ts). */

export type ShowcaseKind = "booked" | "proposed" | "external" | "block";

export interface ShowcaseItem {
  id: string;
  kind: ShowcaseKind;
  label: string;
  start: Date;
  end: Date;
  href: string | null;
}

export interface BoatShowcaseData {
  upcoming: ShowcaseItem[];
  /** 18 weeks, Monday first: booked hours per boat-local day; `proposed` = a quote hold that day. */
  days: { key: string; hours: number; proposed: boolean; future: boolean }[];
  /** Trailing 12 months, current last. `bookedCents`: the boat's own lines on booked trips. */
  months: { key: string; label: string; bookedCents: number; trips: number; hours: number }[];
  /** The all-in "from" price guests see (rule 4.1); null without an active rate. */
  fromCents: number | null;
  kpis: { tripsYtd: number; bookedYtdCents: number; avgTripCents: number; hours90: number; utilizationPct: number };
}
