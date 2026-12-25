import Link from "next/link";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { dayWords } from "@/shared/domain/when-words";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow } from "../chat.types";
import { lastWords } from "./chat-words";

/**
 * A conversation in the team's Messages (admin and broker), the guest's
 * row anatomy on glass: the boat's photo, the guest and when the last line
 * came (on the team's clock, wherever the boat is), the last line ("Team: "
 * when the team wrote it; ink while anything is unread), the boat and day
 * with how many of the guest's lines the team hasn't read, then the trip's
 * stage and "Awaiting reply" while the guest's message is the newest
 * (updates aside). It opens the conversation (`href`); the open one is
 * shaded.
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
    row.boat_name,
    row.starts_at ? dayWords(row.starts_at, row.timezone, now) : null,
  ].filter(Boolean);
  return (
    <Link
      href={href}
      aria-current={selected ? "page" : undefined}
      className="flex gap-3 px-4 py-4 transition-colors hover:bg-glass-hover aria-[current=page]:bg-glass-strong lg:px-6"
    >
      <BoatPhoto
        src={row.main_image}
        alt=""
        sizes="56px"
        className="size-14 shrink-0 rounded-thumb"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate text-body font-semibold">
            {row.guest_name || "Unnamed guest"}
          </span>
          <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
            {lastWords(row.last_message_at, now, "team", row.timezone)}
          </span>
        </span>
        <span
          className={cn(
            "block truncate text-meta",
            unread ? "font-medium text-foreground" : "text-muted-foreground"
          )}
        >
          {row.last_sender === "TEAM" ? "Team: " : null}
          {row.last_body}
        </span>
        <span className="mt-1 flex items-center justify-between gap-3">
          <span className="truncate text-meta text-muted-foreground">{facts.join(" · ")}</span>
          {unread ? (
            <Badge tone="count">
              {row.unread}
              <span className="sr-only"> unread</span>
            </Badge>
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

/** The team owes the guest an answer (domain/unread.ts, awaitingReply). */
export function AwaitingReply() {
  return <Badge tone="warning">Awaiting reply</Badge>;
}
