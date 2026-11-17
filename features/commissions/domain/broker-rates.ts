import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import { formatBps } from "@/shared/money/cents";
import { COMMISSION_BASIS_WORDS, rateWords } from "@/shared/money/commission";

/**
 * Broker rates' words (PORTALS 9.9). Only an outside broker who signs in,
 * and whose login isn't an admin's, has clients and earns (rule 13.3, B41):
 * paid by Zelle, at their rate, on the trips assigned to them. Every other
 * record (a team one, one with no login, an admin's) earns nothing and is
 * kept for its history. Pure.
 */

export type NotEarning = "team" | "no-login" | "admin";

/** Why this broker record earns nothing, or null when it can earn. */
export function notEarning(b: {
  isTeam: boolean;
  userId: string | null;
  loginIsAdmin: boolean;
}): NotEarning | null {
  if (b.isTeam) return "team";
  if (b.userId === null) return "no-login";
  return b.loginIsAdmin ? "admin" : null;
}

/**
 * "12.5", "12.5%" or " 10 " → basis points (1250, 1000); blank → null
 * (no default rate). Anything else, or outside 0–100%, is an error message.
 */
export function parsePercentToBps(
  raw: string | null | undefined
): { ok: true; bps: number | null } | { ok: false; message: string } {
  const text = (raw ?? "").trim().replace(/%$/, "").trim();
  if (text === "") return { ok: true, bps: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text))
    return { ok: false, message: "Enter a percent, like 10 or 12.5" };
  const bps = Math.round(Number(text) * 100);
  if (bps > 10_000) return { ok: false, message: "A commission can't be over 100%" };
  return { ok: true, bps };
}

/** "of the trip price" → "Of the trip price", to start a line. */
const opening = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What a broker's rate is a share of (B42), said once wherever the rate is set. */
export const RATE_HINT = `${opening(COMMISSION_BASIS_WORDS.TRIP_PRICE)}, before tax. A booked trip keeps the rate it was booked at.`;

/** The Broker panel's one line for a record that can't earn (a team record, an admin's). */
export const TEAM_DOESNT_EARN = "Doesn't earn: on the KOS team";

const NOT_EARNING_WORDS: Record<NotEarning, string> = {
  team: "Team",
  "no-login": "No login",
  admin: "Admin",
};

/** A Broker rates row's line: "10% of the trip price · Paid by Zelle", "No login · Doesn't earn". */
export function rateLine(b: { rateBps: number | null; notEarning: NotEarning | null }): string {
  if (b.notEarning) return `${NOT_EARNING_WORDS[b.notEarning]} · Doesn't earn`;
  if (b.rateBps === null) return "No rate set · No commission until it has one";
  return `${rateWords(b.rateBps)} · Paid by Zelle`;
}

/** "Paid by Zelle to (305) 555-0142", or "Paid by Zelle" when KOS has none on file. */
export function zelleLine(zelleContact: string | null): string {
  return zelleContact ? `Paid by Zelle to ${zelleLabel(zelleContact)}` : "Paid by Zelle";
}

/**
 * Earnings' Your rate (PORTALS 5.1): the rate, what it's a share of and where their Zelle goes for
 * a broker who earns, no rate yet, or, for a record that can't earn (the
 * team's, an admin's), no rate and no payment words.
 */
export function earningsRate(b: {
  rateBps: number | null;
  notEarning: NotEarning | null;
  zelleContact?: string | null;
}): {
  value: string;
  line: string;
} {
  if (b.notEarning) return { value: "None", line: "The KOS team doesn't earn commission" };
  if (b.rateBps === null) return { value: "Not set", line: "No commission until it has one" };
  return {
    value: formatBps(b.rateBps),
    line: `${opening(COMMISSION_BASIS_WORDS.TRIP_PRICE)} · ${zelleLine(b.zelleContact ?? null)}`,
  };
}
