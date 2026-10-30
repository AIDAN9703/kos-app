import { format, parse } from "date-fns";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import type { CommissionLine } from "./commission-lines";

/**
 * How one trip's commission reads, on Money > Commissions and the broker's
 * Earnings (PORTALS 9.9, 5.1): its state as a chip, and when it's payable or
 * when and how it was paid.
 */

/** "This year" is the team's, where the desk is, never the server's clock. */
const TEAM_TIMEZONE = "America/New_York";

export const COMMISSION_STATE_WORDS: Record<CommissionLine["state"], string> = {
  ESTIMATE: "Estimate",
  OWED: "Owed",
  PAID: "Paid",
};

export type CommissionTone = "ok" | "neutral" | "warn" | "info";

/** Paid green; an estimate neutral; owed amber once it's payable, blue before. */
export function commissionTone(line: Pick<CommissionLine, "state" | "payable">): CommissionTone {
  if (line.state === "PAID") return "ok";
  if (line.state === "ESTIMATE") return "neutral";
  return line.payable ? "warn" : "info";
}

/** "2026-11-08" → "Sun, Nov 8", with the year when it isn't `now`'s ("Fri, Jan 1, 2027"). */
function shownDay(day: LocalDate, now: Date): string {
  const date = parse(day, "yyyy-MM-dd", now);
  const thisYear = day.slice(0, 4) === localDate(now, TEAM_TIMEZONE).slice(0, 4);
  return format(date, thisYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/**
 * "Mon, Nov 9 · Zelle" or "Mon, Nov 9 · payroll" once paid (the chip beside
 * it says Paid); "Payable Sun, Nov 8" before; null when there's no day yet.
 */
export function commissionWhen(
  line: Pick<CommissionLine, "state" | "payableOn" | "paidOn" | "paidVia">,
  now: Date = new Date()
): string | null {
  if (line.state === "PAID") {
    const via = line.paidVia === "PAYROLL" ? "payroll" : line.paidVia === "ZELLE" ? "Zelle" : null;
    return [line.paidOn && shownDay(line.paidOn, now), via].filter(Boolean).join(" · ") || null;
  }
  return line.payableOn ? `Payable ${shownDay(line.payableOn, now)}` : null;
}
