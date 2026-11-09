import Link from "next/link";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { surface } from "@/features/profile/components/surface";
import { dayWords } from "@/features/trips/components/shared/when-words";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow } from "../chat.types";
import { lastWords } from "./chat-words";

/**
 * A conversation in the guest's Messages: the boat's photo, the boat (bold
 * while anything is unread) and when the last line came, the trip's number
 * and day, then the last line ("You: " when it's theirs) and how many lines
 * they haven't read. It opens the conversation; the open one is shaded.
 */
export function InboxRow({
  row,
  now,
  selected,
}: {
  row: ChatInboxRow;
  now: Date;
  selected: boolean;
}) {
  const unread = row.unread > 0;
  return (
    <Link
      href={`/profile/messages/${row.trip_id}`}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 px-4 py-3.5 transition-colors",
        selected ? "bg-slate-100" : "hover:bg-slate-50"
      )}
    >
      <BoatPhoto src={row.main_image} alt="" sizes="56px" className="size-14 shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[15px] text-primary",
              unread ? "font-bold" : "font-semibold"
            )}
          >
            {row.boat_name ?? "Your trip"}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-slate-500">
            {lastWords(row.last_message_at, now, row.timezone)}
          </span>
        </span>
        <span className="block truncate text-[13px] text-slate-500">
          {formatTripRef(row.number)} ·{" "}
          {row.starts_at ? dayWords(row.starts_at, row.timezone, now) : "Date to be confirmed"}
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-sm",
              unread ? "font-medium text-slate-900" : "text-slate-600"
            )}
          >
            {row.last_sender === "GUEST" ? "You: " : null}
            {row.last_body}
          </span>
          {unread ? (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold tabular-nums text-primary-foreground">
              {row.unread}
              <span className="sr-only"> unread</span>
            </span>
          ) : null}
        </span>
      </span>
    </Link>
  );
}

/** The guest's Messages while they load: three rows in a card. */
export function InboxRowsLoading() {
  return (
    <div className={cn(surface, "divide-y divide-slate-200/80 overflow-hidden")}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <div className="size-14 shrink-0 animate-pulse rounded-xl bg-slate-100" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-4 w-2/5 animate-pulse rounded-full bg-slate-100" />
            <div className="h-3 w-1/3 animate-pulse rounded-full bg-slate-100" />
            <div className="h-3 w-3/4 animate-pulse rounded-full bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
