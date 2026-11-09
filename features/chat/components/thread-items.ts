import type { ChatSender } from "@/shared/domain/values";
import type { ChatMessageRow } from "../chat.types";
import { dayDividerWords } from "./chat-words";

/**
 * A thread as it reads down the page (ThreadView), worked out once and
 * pure: a divider at each new day, a "New" divider before the first line
 * that was unread when the page opened, the trip's updates on their own,
 * and the messages in groups. A group is one writer's lines in a row, each
 * within 10 minutes of the one before; a day, an update or the "New"
 * divider ends it.
 */

/** Lines further apart than this start a new group. */
export const GROUP_GAP_MS = 10 * 60_000;

export type ThreadItem =
  | { kind: "day"; key: string; label: string }
  | { kind: "new"; key: string }
  | { kind: "update"; key: string; line: ChatMessageRow }
  | {
      kind: "group";
      key: string;
      sender: Exclude<ChatSender, "UPDATE">;
      authorId: string | null;
      lines: ChatMessageRow[];
    };

/**
 * `lines` oldest first; `newFrom` is the id of the first line unread when
 * the page opened (null: nothing was). Days are on `timeZone`'s calendar,
 * worded against `now`.
 */
export function threadItems(
  lines: readonly ChatMessageRow[],
  { newFrom, now, timeZone }: { newFrom: string | null; now: Date; timeZone: string }
): ThreadItem[] {
  const items: ThreadItem[] = [];
  let day: string | null = null;
  let group: Extract<ThreadItem, { kind: "group" }> | null = null;
  for (const line of lines) {
    const label = dayDividerWords(line.created_at, now, timeZone);
    if (label !== day) {
      day = label;
      group = null;
      items.push({ kind: "day", key: `day-${line.id}`, label });
    }
    if (line.id === newFrom) {
      group = null;
      items.push({ kind: "new", key: "new" });
    }
    if (line.sender === "UPDATE") {
      group = null;
      items.push({ kind: "update", key: line.id, line });
      continue;
    }
    const last = group?.lines.at(-1);
    if (
      group &&
      last &&
      group.sender === line.sender &&
      group.authorId === line.author_user_id &&
      line.created_at.getTime() - last.created_at.getTime() < GROUP_GAP_MS
    ) {
      group.lines.push(line);
      continue;
    }
    group = {
      kind: "group",
      key: line.id,
      sender: line.sender,
      authorId: line.author_user_id,
      lines: [line],
    };
    items.push(group);
  }
  return items;
}

/** "Ada Team" → "Ada": the chat names people by first name only. */
export function firstName(name: string | null | undefined): string | null {
  return name?.trim().split(/\s+/)[0] || null;
}
