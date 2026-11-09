import type { ChatSender } from "@/shared/domain/values";
import type { ChatSide } from "./chat-access";

/**
 * Unread, by side (ARCHITECTURE 7.1). The guest has their own read mark;
 * the KOS team shares one, so any admin or the trip's broker opening or
 * answering a thread clears it for the whole team. A side's unread lines
 * are the other side's, posted after its mark (all of them before it has
 * one): for the guest, the team's messages and the trip's updates; for the
 * team, the guest's messages only. The inbox and count queries count the
 * same way in SQL (chat.reads.ts, inboxQuery and unreadQuery).
 */

/** Whose lines are unread for this side. */
export function unreadSenders(side: ChatSide): readonly ChatSender[] {
  return side === "guest" ? ["TEAM", "UPDATE"] : ["GUEST"];
}

/** Unread for this side: the other side posted it after the side's read mark (or there's none). */
export function isUnread(
  line: { sender: ChatSender; created_at: Date },
  side: ChatSide,
  readAt: Date | null
): boolean {
  return unreadSenders(side).includes(line.sender) && (readAt === null || line.created_at > readAt);
}

/**
 * The team owes the guest an answer: of the people's messages (updates
 * aside), the newest is the guest's. `rows` newest first, as a thread reads
 * them; an inbox row works it out in SQL the same way (last_writer).
 */
export function awaitingReply(rows: readonly { sender: ChatSender }[]): boolean {
  return rows.find((m) => m.sender !== "UPDATE")?.sender === "GUEST";
}

/** A count in a top bar or a menu: the unread lines across someone's conversations, added up. */
export function unreadTotal(rows: readonly { unread: number }[]): number {
  return rows.reduce((total, row) => total + row.unread, 0);
}

/** The count as it's shown: nothing at none, "9+" past nine (as the bell). */
export function unreadBadge(total: number): string | null {
  if (total <= 0) return null;
  return total > 9 ? "9+" : String(total);
}

const MINUTE_MS = 60_000;

/** How long a line waits unread before its side is emailed. */
export const NUDGE_AFTER_MS = 10 * MINUTE_MS;
/** At most one email per trip per side this often. */
export const NUDGE_EVERY_MS = 60 * MINUTE_MS;
/** Lines older than this never send one: the job's first run mails out no history. */
export const NUDGE_LOOKBACK_MS = 48 * 60 * MINUTE_MS;

/**
 * Email a side that something is waiting (the chat-nudges job)? Yes when
 * the oldest line they haven't seen, of those posted since they were last
 * emailed, has gone unread for 10 minutes, and they weren't emailed about
 * this trip in the last hour. A line read within 10 minutes sends nothing,
 * and a run of lines sends one email.
 */
export function nudgeDue(
  s: { oldestUnseenAt: Date | null; nudgedAt: Date | null },
  now: Date
): boolean {
  if (!s.oldestUnseenAt) return false;
  if (now.getTime() - s.oldestUnseenAt.getTime() < NUDGE_AFTER_MS) return false;
  return s.nudgedAt === null || now.getTime() - s.nudgedAt.getTime() >= NUDGE_EVERY_MS;
}
