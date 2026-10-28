import type { CommissionLine } from "./commission-lines";
import { dayWords, shortDayWords } from "./commission-words";

/**
 * How one trip's commission reads, on Money > Commissions and the broker's
 * Earnings (PORTALS 9.9, 5.1): its state as a chip, and when it's payable or
 * when and how it was paid.
 */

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

/** "Nov 9 · Zelle" or "Nov 9 · payroll" once paid; "Payable Sun Nov 8" before; null when there's no day yet. */
export function commissionWhen(
  line: Pick<CommissionLine, "state" | "payableOn" | "paidOn" | "paidVia">
): string | null {
  if (line.state === "PAID") {
    const via = line.paidVia === "PAYROLL" ? "payroll" : line.paidVia === "ZELLE" ? "Zelle" : null;
    return [line.paidOn && shortDayWords(line.paidOn), via].filter(Boolean).join(" · ") || null;
  }
  return line.payableOn ? `Payable ${dayWords(line.payableOn)}` : null;
}
