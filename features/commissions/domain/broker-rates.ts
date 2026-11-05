import { formatBps } from "@/shared/money/cents";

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

const NOT_EARNING_WORDS: Record<NotEarning, string> = {
  team: "Team",
  "no-login": "No login",
  admin: "Admin",
};

/** A Broker rates row's line: "10% · Outside · Paid by Zelle", "Team · Doesn't earn". */
export function rateLine(b: { rateBps: number | null; notEarning: NotEarning | null }): string {
  if (b.notEarning) return `${NOT_EARNING_WORDS[b.notEarning]} · Doesn't earn`;
  if (b.rateBps === null) return "No rate set · Outside · No commission until it has one";
  return `${formatBps(b.rateBps)} · Outside · Paid by Zelle`;
}

/**
 * Earnings' Your rate (PORTALS 5.1): the rate and Zelle for a broker who
 * earns, no rate yet, or, for a record that can't earn (the team's, an
 * admin's), no rate and no payment words.
 */
export function earningsRate(b: { rateBps: number | null; notEarning: NotEarning | null }): {
  value: string;
  line: string;
} {
  if (b.notEarning) return { value: "None", line: "The KOS team doesn't earn commission" };
  if (b.rateBps === null) return { value: "Not set", line: "No commission until it has one" };
  return { value: formatBps(b.rateBps), line: "Paid by Zelle" };
}
