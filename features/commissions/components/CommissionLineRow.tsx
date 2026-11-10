import { dayLabel, MoneyChip, MoneyRow } from "@/features/money/components/MoneyRow";
import { rateWords } from "@/shared/money";
import type { CommissionLine } from "../commissions.types";
import { COMMISSION_STATE_WORDS, commissionTone, commissionWhen } from "../domain/line-words";

/**
 * One trip's commission (Money > Commissions, the broker's Earnings): the
 * trip, its boat and day, Estimate, Owed or Paid, the amount, and when it's
 * payable or was paid. The rate shows when the trip kept one other than the
 * broker's rate today, or an older basis (a share of KOS keeps). Without
 * `href` the trip doesn't open.
 */
export function CommissionLineRow({
  line,
  href,
  brokerRateBps,
}: {
  line: CommissionLine;
  href?: string;
  brokerRateBps: number | null;
}) {
  const when = commissionWhen(line);
  return (
    <MoneyRow
      href={href}
      title={line.tripRef}
      sub={[line.boatName, line.startsOn && dayLabel(line.startsOn)].filter(Boolean).join(" · ")}
      meta={
        <>
          <MoneyChip tone={commissionTone(line)}>{COMMISSION_STATE_WORDS[line.state]}</MoneyChip>
          {line.rateBps !== null &&
          (line.rateBps !== brokerRateBps || line.basis !== "TRIP_PRICE") ? (
            <span>at {rateWords(line.rateBps, line.basis)}</span>
          ) : null}
        </>
      }
      amountCents={line.amountCents}
      action={when ? <span>{when}</span> : null}
    />
  );
}
