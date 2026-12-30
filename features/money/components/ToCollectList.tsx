import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import type { CollectGroupKey, CollectRow, ToCollectVM } from "../money.types";
import { CopyTripLinkButton } from "./CopyTripLinkButton";
import { dayLabel, FiguresBehind, MoneyChip, MoneyGroup, MoneyRow } from "./MoneyRow";
import { SendBalanceLinkButton } from "./SendBalanceLinkButton";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";

const GROUPS: Record<CollectGroupKey, { title: string; tone: "bad" | "warn" | "neutral" }> = {
  OVERDUE: { title: "Overdue", tone: "bad" },
  THIS_WEEK: { title: "Due this week", tone: "warn" },
  LATER: { title: "Later", tone: "neutral" },
  CLEARING: { title: "Bank payments clearing", tone: "neutral" },
};

/** When it's due, in words: "Overdue 2 days", "Due today", "Due Fri, Nov 20"; "Clearing" once a bank payment covers it. */
function DueChip({ row }: { row: CollectRow }) {
  if (row.clearing) return <MoneyChip tone="neutral">Clearing</MoneyChip>;
  if (row.dueDate === null) return <MoneyChip tone="neutral">No due date</MoneyChip>;
  if (row.overdue) {
    return (
      <MoneyChip tone="bad">
        {row.days ? `Overdue ${plural(row.days, "day")}` : "Overdue"}
      </MoneyChip>
    );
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
 * opens the trip. Send link (gold, the row's next step) sends the guest
 * their trip link to pay what's left (email, and text when they agreed);
 * Copy pay link copies it to paste anywhere. With no email or texts on file,
 * only Copy pay link. A trip whose figures are being worked out again isn't
 * listed yet, so the line over the list says how many there are.
 */
export function ToCollectList({ data }: { data: ToCollectVM }) {
  if (data.groups.length === 0) {
    return (
      <GlassPanel title="Nothing to collect">
        <FiguresBehind trips={data.behind} />
        <EmptyLine>
          Every booked trip is paid in full. What guests owe shows here, overdue first.
        </EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <>
      <FiguresBehind trips={data.behind} />
      {data.groups.map((group) => (
        <MoneyGroup key={group.key} title={GROUPS[group.key].title} tone={GROUPS[group.key].tone}>
          {group.rows.map((row) => (
            <MoneyRow
              key={row.tripId}
              href={`/admin/trips/${row.tripId}`}
              title={row.guestName}
              sub={row.tripRef}
              meta={
                <>
                  <DueChip row={row} />
                  {/* Part of it is on its way: why there's no link to send or copy. */}
                  {row.clearingCents > 0 && !row.clearing ? (
                    <MoneyChip tone="neutral">{formatCents(row.clearingCents)} clearing</MoneyChip>
                  ) : null}
                </>
              }
              amountCents={row.balanceCents}
              // Nothing to send or copy while a bank payment is clearing: no action at all.
              action={
                row.clearingCents > 0 ? undefined : (
                  <>
                    {row.send ? (
                      <SendBalanceLinkButton tripId={row.tripId} channels={row.send} />
                    ) : null}
                    <CopyTripLinkButton tripId={row.tripId} />
                  </>
                )
              }
            />
          ))}
        </MoneyGroup>
      ))}
    </>
  );
}
