import type { TimelineItem } from "@/features/admin/dashboard.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { cn } from "@/shared/lib/utils/general-utils";
import { Panel } from "./Panel";
import { elapsed } from "./format";

/** Money that went wrong reads red; the rest is plain. */
const PROBLEMS = new Set<string>([
  EVENT_TYPES.PAYMENT_FAILED,
  EVENT_TYPES.REFUND_FAILED,
  EVENT_TYPES.DISPUTE_OPENED,
  EVENT_TYPES.PAYMENT_ON_CLOSED_TRIP,
]);

/** Money in: the lines that bring it. */
const MONEY_IN = new Set<string>([EVENT_TYPES.PAYMENT_RECEIVED, EVENT_TYPES.PAYMENT_RECORDED]);

/**
 * Money that moved across every trip, newest first: payments, refunds,
 * failed charges and disputes, as the history recorded them, with who did it.
 */
export function ActivityLog({
  items,
  now,
  note,
  className,
}: {
  items: TimelineItem[];
  now: Date;
  note?: string;
  className?: string;
}) {
  return (
    <Panel title="Activity" note={note} className={className} bodyClassName="max-h-[640px] overflow-y-auto xl:max-h-none">
      {items.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">No payments yet.</p>
      ) : (
        <ul className="p-2">
          {items.map((a) => (
            <li key={a.id} className="flex items-start gap-3 rounded-xl px-3 py-2.5">
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 size-1.5 shrink-0 rounded-full",
                  PROBLEMS.has(a.type) ? "bg-destructive" : MONEY_IN.has(a.type) ? "bg-success" : "bg-muted-foreground/50"
                )}
              />
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block text-[13px] font-medium leading-snug",
                    PROBLEMS.has(a.type) ? "text-destructive" : "text-foreground"
                  )}
                >
                  {a.summary}
                </span>
                {a.actorName ? <span className="block truncate text-xs text-muted-foreground">{a.actorName}</span> : null}
              </span>
              <span className="shrink-0 pt-0.5 text-[11px] tabular-nums text-muted-foreground">
                {elapsed(a.at, now.getTime())}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
