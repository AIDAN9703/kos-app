"use client";

import Image from "next/image";
import Link from "next/link";

import type { ChatMessageRow, ChatThread } from "@/features/chat/chat.types";
import { lastWords } from "@/features/chat/components/chat-words";
import { Live, POLL_OPEN_MS } from "@/features/chat/components/Live";
import { firstName } from "@/features/chat/components/thread-items";
import { isUnread } from "@/features/chat/domain/unread";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { personInitials } from "@/shared/lib/utils/people-display";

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
      aside={fresh > 0 ? <Badge tone="info">{fresh} new</Badge> : null}
      className={className}
    >
      {latest ? (
        <div className="flex gap-3">
          <LineAvatar line={latest} />
          <div className="min-w-0">
            <p className="text-meta text-muted-foreground">
              {/* The server's clock, so the words match on both sides of hydration. */}
              {byline(latest)},{" "}
              {lastWords(latest.created_at, thread.readAt, "guest", thread.timezone)}
            </p>
            <p className="mt-1 line-clamp-2 whitespace-pre-line text-body">{latest.body}</p>
          </div>
        </div>
      ) : (
        <p className="text-body text-muted-foreground">
          Questions about this trip? Message the KOS Yachts team.
        </p>
      )}
      <Button asChild variant="secondary" className="mt-4">
        <Link href={href}>{latest ? "Open messages" : "Message the team"}</Link>
      </Button>
    </ProfileCard>
  );
}

/** The team's mark, or the guest's own initials. */
function LineAvatar({ line }: { line: ChatMessageRow }) {
  if (line.sender === "TEAM") {
    return (
      <Avatar size="sm">
        <AvatarFallback tone="plain">
          <Image src="/icons/transparent-logo.png" alt="" width={20} height={20} />
        </AvatarFallback>
      </Avatar>
    );
  }
  return (
    <Avatar size="sm">
      <AvatarFallback>{personInitials(line.author_name ?? "You")}</AvatarFallback>
    </Avatar>
  );
}

/** "You", or the team member's first name with "KOS Yachts" (never a full name). */
function byline(line: ChatMessageRow): string {
  if (line.sender === "GUEST") return "You";
  const first = firstName(line.author_name);
  return first ? `${first} · KOS Yachts` : "KOS Yachts";
}
