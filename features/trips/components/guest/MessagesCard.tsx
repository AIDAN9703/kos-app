"use client";

import Link from "next/link";

import type { ChatMessageRow, ChatThread } from "@/features/chat/chat.types";
import { sentWords } from "@/features/chat/components/chat-words";
import { Live, POLL_OPEN_MS } from "@/features/chat/components/Live";
import { firstName } from "@/features/chat/components/thread-items";
import { isUnread } from "@/features/chat/domain/unread";
import { Chip } from "@/features/profile/components/Chip";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { Button } from "@/shared/components/ui/button";

/**
 * The trip's conversation with the KOS Yachts team, at a glance: the newest
 * message, how many are new, and the way into the full conversation (the
 * writing happens there). It stays live, so a reply turns up while the page
 * is open; looking here doesn't mark anything read.
 */
export function MessagesCard({ thread, className }: { thread: ChatThread; className?: string }) {
  return (
    <Live feed={thread} poll={POLL_OPEN_MS}>
      {({ rows }) => <Snapshot thread={thread} rows={rows} className={className} />}
    </Live>
  );
}

function Snapshot({
  thread,
  rows,
  className,
}: {
  thread: ChatThread;
  rows: readonly ChatMessageRow[];
  className?: string;
}) {
  const href = `/profile/messages/${thread.tripId}`;
  const fresh = rows.filter((row) => isUnread(row, "guest", thread.readMark)).length;
  // The rows come newest first; updates aren't anyone's message.
  const latest = rows.find((row) => row.sender === "TEAM" || row.sender === "GUEST");

  return (
    <ProfileCard
      id="messages"
      title="Messages"
      aside={fresh > 0 ? <Chip tone="info">{fresh} new</Chip> : null}
      className={className}
    >
      {latest ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-[15px] font-semibold text-primary">{byline(latest)}</p>
            <p className="text-[13px] text-slate-500">
              {/* The server's clock, so the words match on both sides of hydration. */}
              {sentWords(latest.created_at, thread.readAt, thread.timezone)}
            </p>
          </div>
          <p className="mt-1 line-clamp-2 whitespace-pre-line text-[15px] leading-6 text-slate-700">
            {latest.body}
          </p>
          <Button asChild size="pill" className="mt-4">
            <Link href={href}>Open messages</Link>
          </Button>
        </>
      ) : (
        <>
          <p className="text-[15px] leading-6 text-slate-600">
            Questions about this trip? Message the KOS Yachts team.
          </p>
          <Button asChild size="pill" className="mt-4">
            <Link href={href}>Message the team</Link>
          </Button>
        </>
      )}
    </ProfileCard>
  );
}

/** "You", or the team member's first name with "KOS Yachts" (never a full name). */
function byline(line: ChatMessageRow): string {
  if (line.sender === "GUEST") return "You";
  const first = firstName(line.author_name);
  return first ? `${first} · KOS Yachts` : "KOS Yachts";
}
