import Link from "next/link";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { dayWords } from "@/features/trips/components/shared/when-words";
import { Badge } from "@/shared/components/ui/badge";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow } from "../chat.types";
import { lastWords } from "./chat-words";

/**
 * A conversation in the guest's Messages, full bleed with no dividers: the
 * boat's photo, the boat and when the last line came, the last line ("You: "
 * when it's theirs; ink while anything is unread), then the trip's day and
 * how many lines they haven't read. It opens the conversation; the open one
 * is shaded. The trip's status is said once, in the details rail.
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
      className="flex gap-3 px-4 py-4 transition-colors hover:bg-muted aria-[current=page]:bg-muted lg:px-6"
    >
      <BoatPhoto
        src={row.main_image}
        alt=""
        sizes="56px"
        className="size-14 shrink-0 rounded-thumb"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate text-body font-semibold">{row.boat_name ?? "Your trip"}</span>
          <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
            {lastWords(row.last_message_at, now, row.timezone)}
          </span>
        </span>
        <span
          className={cn(
            "block truncate text-meta",
            unread ? "font-medium text-foreground" : "text-muted-foreground"
          )}
        >
          {row.last_sender === "GUEST" ? "You: " : null}
          {row.last_body}
        </span>
        <span className="mt-1 flex items-center justify-between gap-3">
          <span className="truncate text-meta text-muted-foreground">
            {row.starts_at ? dayWords(row.starts_at, row.timezone, now) : "Date to be confirmed"}
          </span>
          {unread ? (
            <Badge tone="count">
              {row.unread}
              <span className="sr-only"> unread</span>
            </Badge>
          ) : null}
        </span>
      </span>
    </Link>
  );
}

/** The guest's Messages while they load: three rows where the list goes. */
export function InboxRowsLoading() {
  return (
    <div className="pt-6 lg:w-[340px] 2xl:w-[380px]">
      <p role="status" className="sr-only">
        Loading messages
      </p>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-3 px-4 py-4 lg:px-6">
          <Skeleton className="size-14 shrink-0 rounded-thumb" />
          <div className="min-w-0 flex-1 space-y-2 pt-1">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3.5 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
