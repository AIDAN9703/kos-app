import { formatInTimeZone } from "date-fns-tz";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  ATTENTION_FLAG_LABELS,
  CANCEL_REASON_LABELS,
  LOST_REASON_LABELS,
} from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import type { CancelReason, LostReason } from "@/shared/domain/values";
import { PaymentStatusBadge } from "../shared/PaymentStatusBadge";
import { StageBadge } from "../shared/StageBadge";
import { Chip } from "./fields";

const TONE_TEXT = {
  action: "text-foreground",
  waiting: "text-muted-foreground",
  done: "text-success",
  problem: "text-destructive",
} as const;

/** The attention flags the status line already says in its sentence. */
const SAID_BY_NEXT_STEP: Partial<Record<TripPageVM["nextStep"]["code"], string[]>> = {
  REFUND_DUE: ["REFUND_DUE", "PAYMENT_ON_CLOSED_TRIP"],
  RESOLVE_SLOT: ["PAID_NOT_RESERVED"],
  COLLECT_BALANCE: ["BALANCE_OVERDUE"],
  DECIDE_OWNER_PAY: ["OWNER_PAY_DECISION", "OWNER_PAY_MISSING"],
  PRICE: ["OWNER_PAY_MISSING"],
};

function closeReasonLabel(reason: LostReason | CancelReason, stage: TripPageVM["stage"]): string {
  return stage === "LOST"
    ? LOST_REASON_LABELS[reason as LostReason]
    : CANCEL_REASON_LABELS[reason as CancelReason];
}

/**
 * Where the trip stands, in one line instead of a stepper: its stage and
 * payment chips, then "Next:" and the one thing to do (nextStep), and what
 * else needs a person (attention flags), as quiet chips.
 */
export function StatusLine({ trip }: { trip: TripPageVM }) {
  const next = trip.nextStep;
  const said = SAID_BY_NEXT_STEP[next.code] ?? [];
  const flags = trip.attention.filter((f) => !said.includes(f));
  const due =
    next.dueAt !== null
      ? formatInTimeZone(next.dueAt, trip.timezone, "EEE, MMM d 'at' h:mm a zzz")
      : null;

  return (
    <div className="glass-panel mb-4 flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
      <div className="flex flex-wrap items-center gap-2">
        <StageBadge stage={trip.stage} />
        {trip.money.totalCents > 0 || trip.money.receivedCents > 0 ? (
          <PaymentStatusBadge status={trip.money.status} />
        ) : null}
        {trip.noShow ? <Chip>No-show</Chip> : null}
      </div>
      <p className={cn("min-w-0 flex-1 text-sm", TONE_TEXT[next.tone])}>
        {next.tone === "done" ? null : (
          <span className="mr-1.5 font-semibold text-foreground">Next:</span>
        )}
        <span className={cn(next.tone === "action" && "font-medium")}>{next.label}</span>
        {due && next.code === "WAIT_FOR_PAYMENT" ? (
          <span className="text-muted-foreground"> · dates held until {due}</span>
        ) : null}
        {trip.close ? (
          <span className="text-muted-foreground">
            {" "}
            · {closeReasonLabel(trip.close.reason, trip.stage)}
            {trip.close.by ? `, by ${trip.close.by}` : ""}
            {trip.close.note ? `: ${trip.close.note}` : ""}
          </span>
        ) : null}
      </p>
      {flags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {flags.map((f) => (
            <Chip key={f}>{ATTENTION_FLAG_LABELS[f]}</Chip>
          ))}
        </div>
      ) : null}
    </div>
  );
}
