import Link from "next/link";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { dayWords } from "@/features/trips/components/shared/when-words";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow } from "../chat.types";
import { lastWords } from "./chat-words";

/**
 * A conversation in the team's Messages (admin and broker): the boat's
 * photo, the guest (bold while anything is unread) and when the last line
 * came, the trip's number, boat and day, the last line ("Team: " when the
 * team wrote it), then the trip's stage, "Awaiting reply" while the guest's
 * message is the newest (updates aside), and how many of the guest's lines the team hasn't read. It
 * opens the conversation (`href`); the open one is shaded.
 */
export function TeamInboxRow({
  row,
  now,
  href,
  selected = false,
}: {
  row: ChatInboxRow;
  now: Date;
  href: string;
  selected?: boolean;
}) {
  const unread = row.unread > 0;
  const facts = [
    formatTripRef(row.number),
    row.boat_name,
    row.starts_at ? dayWords(row.starts_at, row.timezone, now) : null,
  ].filter(Boolean);
  return (
    <Link
      href={href}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "flex gap-3 px-4 py-3.5 transition-colors",
        selected ? "bg-glass-strong" : "hover:bg-glass-hover"
      )}
    >
      <BoatPhoto src={row.main_image} alt="" sizes="48px" className="size-12 shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-sm text-foreground",
              unread ? "font-semibold" : "font-medium"
            )}
          >
            {row.guest_name || "Unnamed guest"}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {lastWords(row.last_message_at, now, row.timezone)}
          </span>
        </span>
        <span className="block truncate text-[13px] text-muted-foreground">
          {facts.join(" · ")}
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[13px]",
              unread ? "text-foreground" : "text-muted-foreground"
            )}
          >
            {row.last_sender === "TEAM" ? "Team: " : null}
            {row.last_body}
          </span>
          {unread ? (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold tabular-nums text-primary-foreground">
              {row.unread}
              <span className="sr-only"> unread</span>
            </span>
          ) : null}
        </span>
        <span className="mt-2 flex flex-wrap gap-1.5">
          <StageBadge stage={row.stage} />
          {row.last_writer === "GUEST" ? <AwaitingReply /> : null}
        </span>
      </span>
    </Link>
  );
}

/** The team owes the guest an answer (domain/unread.ts, awaitingReply). A chip in StageBadge's style. */
export function AwaitingReply() {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-medium text-warning ring-1 ring-inset ring-warning/30">
      Awaiting reply
    </span>
  );
}
