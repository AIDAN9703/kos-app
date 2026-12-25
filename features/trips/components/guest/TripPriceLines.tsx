import { formatInTimeZone } from "date-fns-tz";

import { dueDateLabel } from "@/features/profile/trip-presentation";
import { lengthWords } from "@/features/trips/domain/money-card-facts";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Separator } from "@/shared/components/ui/separator";
import { formatCents } from "@/shared/money/cents";
import { PAYMENT_METHOD_LABELS } from "@/shared/money/method-words";
import { balanceIsClearing } from "@/shared/money/schedule";

/**
 * A trip's price as a receipt: every line, the service fee among them (rule
 * 4.1), a hairline, the total. The full receipt (the trip page's price card)
 * goes on to each payment and refund, adding up to what's paid, then the
 * balance. `compact` (the messages rail) says what's paid as one line. A
 * closed trip has no balance, and neither has one nothing was paid on yet
 * (it would only repeat the total). Its due date is said in grey; the trip's status
 * is where an overdue balance shows in red.
 */
export function TripPriceLines({ trip, compact = false }: { trip: MyTripVM; compact?: boolean }) {
  const { money, timezone } = trip;

  if (trip.lines.length === 0) {
    return (
      <p className="text-body text-muted-foreground">
        We&apos;re pricing your trip. The total, with everything included, appears here and in your
        email.{trip.waitingCode ? ` Your code ${trip.waitingCode} is saved with it.` : null}
      </p>
    );
  }

  const closed = trip.stage === "CANCELLED" || trip.stage === "LOST";
  const paid = trip.payments.length > 0 || trip.refunds.length > 0;
  const due = money.balanceCents > 0 && money.dueDate ? dueDateLabel(money.dueDate) : null;
  const balanceSub = balanceIsClearing(money)
    ? "Bank payment clearing"
    : due && `${trip.overdue ? "Was due" : "Due"} ${due}`;
  const balance =
    closed || !paid ? null : (
      <KeyValueRow
        label="Balance"
        sub={balanceSub}
        value={
          money.balanceCents > 0 ? (
            formatCents(money.balanceCents)
          ) : (
            <span className="text-success">Paid in full</span>
          )
        }
      />
    );

  return (
    <div>
      <KeyValueList>
        {trip.lines.map((line, i) => {
          const { label, sub } = lineWords(line, trip);
          return (
            <KeyValueRow
              key={`${line.label}-${i}`}
              label={label}
              sub={sub}
              value={formatCents(line.amountCents)}
              emphasis="plain"
            />
          );
        })}
      </KeyValueList>
      <Separator className="my-4" />
      <KeyValueList>
        <KeyValueRow label="Total" value={formatCents(money.totalCents)} emphasis="total" />
        {compact && paid ? (
          <KeyValueRow label="Paid" value={formatCents(money.paidCents)} emphasis="plain" />
        ) : null}
        {compact ? balance : null}
      </KeyValueList>

      {!compact && paid ? (
        <>
          <h3 className="mt-6 text-meta font-semibold text-muted-foreground">Payments</h3>
          <KeyValueList className="mt-3">
            {trip.payments.map((p, i) => (
              <KeyValueRow
                key={i}
                label={`${p.receivedAt ? `Paid ${formatInTimeZone(p.receivedAt, timezone, "MMM d")}` : "Clearing"}${p.method ? ` · ${PAYMENT_METHOD_LABELS[p.method]}` : ""}`}
                value={formatCents(p.amountCents)}
                emphasis="plain"
              />
            ))}
            {trip.refunds.map((r, i) => (
              <KeyValueRow
                key={`refund-${i}`}
                label={`${r.dispute ? "Card dispute" : r.status === "PENDING" ? "Refund on its way" : "Refund"}${r.refundedAt ? ` · ${formatInTimeZone(r.refundedAt, timezone, "MMM d")}` : ""}`}
                value={formatCents(-r.amountCents)}
                emphasis="plain"
              />
            ))}
          </KeyValueList>
        </>
      ) : null}

      {!compact && balance ? (
        <>
          <Separator className="my-4" />
          <KeyValueList>{balance}</KeyValueList>
        </>
      ) : null}
    </div>
  );
}

/** A charter line says "Charter", with its boat and length under it; the rest keep their label. */
function lineWords(
  line: MyTripVM["lines"][number],
  trip: MyTripVM
): { label: string; sub: string | null } {
  if (line.kind !== "CHARTER") return { label: line.label, sub: null };
  const boat =
    trip.boats.find((b) => b.tripBoatId === line.tripBoatId) ??
    (trip.boats.length === 1 ? trip.boats[0] : undefined);
  if (!boat) return { label: line.label, sub: null };
  const length = lengthWords(boat.startsAt, boat.endsAt);
  return { label: "Charter", sub: length ? `${boat.name} · ${length}` : boat.name };
}
