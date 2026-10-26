import type { CollectGroupKey, CollectRow, ToCollect } from "../money.types";
import { CopyTripLinkButton } from "./CopyTripLinkButton";
import { dayLabel, MoneyChip, MoneyGroup, MoneyNote, MoneyRow } from "./MoneyRow";

const GROUPS: Record<CollectGroupKey, { title: string; tone: "bad" | "warn" | "neutral" }> = {
  OVERDUE: { title: "Overdue", tone: "bad" },
  THIS_WEEK: { title: "Due this week", tone: "warn" },
  LATER: { title: "Later", tone: "neutral" },
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** When it's due, in words: "Overdue 2 days", "Due today", "Due Fri Nov 20". */
function DueChip({ row }: { row: CollectRow }) {
  if (row.dueDate === null) return <MoneyChip tone="neutral">No due date</MoneyChip>;
  if (row.overdue) {
    return <MoneyChip tone="bad">{row.days ? `Overdue ${plural(row.days, "day")}` : "Overdue"}</MoneyChip>;
  }
  if (row.days === 0) return <MoneyChip tone="warn">Due today</MoneyChip>;
  if (row.days === 1) return <MoneyChip tone="warn">Due tomorrow</MoneyChip>;
  return (
    <MoneyChip tone={row.days !== null && row.days < 7 ? "warn" : "neutral"}>
      Due {dayLabel(row.dueDate)}
    </MoneyChip>
  );
}

/**
 * To collect: what guests still owe on booked trips, overdue first. A row
 * opens the trip; its button copies the guest's trip link, where they pay
 * what's left (sending it from the app comes in wave 2).
 */
export function ToCollectList({ data }: { data: ToCollect }) {
  if (data.groups.length === 0) return <MoneyNote>Nothing to collect.</MoneyNote>;
  return (
    <>
      {data.groups.map((group) => (
        <MoneyGroup key={group.key} title={GROUPS[group.key].title} tone={GROUPS[group.key].tone}>
          {group.rows.map((row) => (
            <MoneyRow
              key={row.tripId}
              href={`/admin/trips/${row.tripId}`}
              title={row.guestName}
              sub={row.tripRef}
              meta={<DueChip row={row} />}
              amountCents={row.balanceCents}
              action={<CopyTripLinkButton tripId={row.tripId} />}
            />
          ))}
        </MoneyGroup>
      ))}
    </>
  );
}
