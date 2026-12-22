import { moneyTabHref } from "@/features/money/components/money-href";
import { PairRows } from "@/features/money/components/MoneyRow";
import type { OwnerPayoutsVM } from "@/features/reports/dashboard.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { RightNow } from "./CashPositionPanel";

/** The owners listed; the rest are on Money > To pay. */
const SHOWN = 8;

/**
 * Owner payouts as they stand (PORTALS 9.1): each owner owed now and for
 * trips still to sail, most owed now first; each opens the owner. Whole
 * dollars, like every figure on the dashboard; To pay has the cents.
 */
export function OwnerPayoutsPanel({
  data,
  allRegions,
}: {
  data: OwnerPayoutsVM;
  allRegions: boolean;
}) {
  const owners = data.owners.slice(0, SHOWN);
  const aside = <RightNow href={moneyTabHref("pay")} label="To pay" allRegions={allRegions} />;
  if (owners.length === 0) {
    return (
      <GlassPanel title="Owner payouts" aside={aside}>
        <EmptyLine>No owner is owed anything right now.</EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel flush title="Owner payouts" aside={aside}>
      <PairRows
        heads={["Owner", "Owed now", "To sail"]}
        money={formatCentsAsWholeDollars}
        rows={owners.map((o) => ({
          key: o.ownerAccountId,
          name: o.name,
          href: `/admin/directory/owners/${o.ownerAccountId}`,
          a: o.owedNowCents,
          b: o.toSailCents,
        }))}
      />
    </GlassPanel>
  );
}
