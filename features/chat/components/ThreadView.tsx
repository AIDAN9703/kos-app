"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { timeWords } from "@/features/trips/components/shared/when-words";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { cn } from "@/shared/lib/utils/general-utils";
import { markChatReadAction, sendChatMessageAction } from "../chat.actions";
import type { ChatMessageRow, ChatThread } from "../chat.types";
import type { ChatSide } from "../domain/chat-access";
import { isUnread, unreadSenders } from "../domain/unread";
import { ChatAvatar } from "./ChatAvatar";
import { ChatComposer } from "./ChatComposer";
import { DayDivider } from "./DayDivider";
import { Live, POLL_OPEN_MS, type Synced } from "./Live";
import { firstName, threadItems, type ThreadItem } from "./thread-items";
import { UpdateLine } from "./UpdateLine";

/**
 * A trip's messages, live, for the guest (the site's light theme) and the
 * team (the portals' dark glass) alike: the lines, oldest at the top, then
 * the composer. Days are split by dividers, and a gold "New" sits before
 * the first line that was unread when it opened; opening scrolls there, or
 * to the newest line. One writer's lines in a row group under one time
 * (thread-items.ts). The reader's own sit on the right; the other side's on
 * the left with a small mark and the writer's first name ("Ada · KOS
 * Yachts" for the guest). The trip's updates run across the middle. A sent
 * message shows at once, faded, until it's saved. Opening the thread, and
 * each line that arrives while it's open, marks it read for the reader's
 * side. Colors are the theme's tokens, so the primary is navy on the site
 * and gold in the portals.
 *
 * `pane` fills its parent, the lines scrolling between a header and the
 * composer (Messages); `panel` caps the lines at 440px (the staff trip
 * page). `empty` is what an empty thread says.
 */
export function ThreadView({
  thread,
  empty,
  layout,
}: {
  thread: ChatThread;
  empty: ReactNode;
  layout: "pane" | "panel";
}) {
  return (
    <Live feed={thread} poll={POLL_OPEN_MS}>
      {(synced) => <ThreadBody thread={thread} synced={synced} empty={empty} layout={layout} />}
    </Live>
  );
}

const MINE = { guest: "GUEST", team: "TEAM" } as const;

/** How close to the bottom still counts as reading the newest lines. */
const NEAR_BOTTOM_PX = 96;

/** The id of the first line unread for `side` (oldest first), unless it's the very first line. */
function firstUnread(rows: readonly ChatMessageRow[], side: ChatSide, mark: Date | null) {
  const oldestFirst = [...rows].reverse();
  const index = oldestFirst.findIndex((m) => isUnread(m, side, mark));
  return index > 0 ? oldestFirst[index].id : null;
}

/**
 * ThreadView inside a `Live` the caller holds, for a frame that reads the
 * same live rows (TripMessagesPanel's "Awaiting reply").
 */
export function ThreadBody({
  thread,
  synced: { rows, settle, stopped },
  empty,
  layout,
}: {
  thread: ChatThread;
  synced: Synced<ChatMessageRow>;
  empty: ReactNode;
  layout: "pane" | "panel";
}) {
  const now = useNow(thread.readAt);
  const [shown, addSending] = useOptimistic(
    rows,
    (current: readonly ChatMessageRow[], sending: ChatMessageRow) =>
      current.some((m) => m.id === sending.id) ? current : [sending, ...current]
  );
  const saved = useMemo(() => new Set(rows.map((m) => m.id)), [rows]);
  // The rows come newest first; the thread reads down to the newest.
  const lines = useMemo(() => [...shown].reverse(), [shown]);
  // "New" stays where it was when the thread opened, as lines arrive and the mark moves.
  const [newFrom] = useState(() => firstUnread(rows, thread.side, thread.readMark));
  const items = threadItems(lines, { newFrom, now, timeZone: thread.timezone });

  // Read: the newest line from the other side, once it's past this side's mark.
  const readMark = useRef(thread.readMark);
  const newestUnread = rows.find((m) => unreadSenders(thread.side).includes(m.sender));
  useEffect(() => {
    if (!newestUnread || !isUnread(newestUnread, thread.side, readMark.current)) return;
    readMark.current = newestUnread.created_at;
    void markChatReadAction({ tripId: thread.tripId, side: thread.side });
  }, [newestUnread, thread.side, thread.tripId]);

  // Opening shows "New", else the newest line; after that a new line scrolls into
  // view while the reader is at the bottom, and always when it's their own.
  const scroller = useRef<HTMLOListElement>(null);
  const opened = useRef(false);
  const atBottom = useRef(true);
  const newestIsMine = lines.at(-1)?.sender === MINE[thread.side];
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (!opened.current) {
      opened.current = true;
      const fresh = el.querySelector<HTMLElement>("[data-new]");
      el.scrollTop = fresh ? fresh.offsetTop - 16 : el.scrollHeight;
      return;
    }
    if (atBottom.current || newestIsMine) el.scrollTop = el.scrollHeight;
  }, [lines.length, newestIsMine]);

  async function send(body: string): Promise<string | null> {
    const message: ChatMessageRow = {
      id: crypto.randomUUID(),
      sender: MINE[thread.side],
      body,
      created_at: new Date(),
      // The writer is the person the page was loaded for, so the line groups with theirs.
      author_user_id: thread.userId,
      author_name: null,
    };
    addSending(message);
    const result = await sendChatMessageAction({
      tripId: thread.tripId,
      side: thread.side,
      messageId: message.id,
      body: message.body,
    });
    if (!result.success) return result.error ?? "Couldn't send the message.";
    if (result.data?.txid) await settle(result.data.txid);
    return null;
  }

  const guestFirst = firstName(thread.guestName);

  return (
    <div className={cn("flex flex-col", layout === "pane" && "min-h-0 flex-1")}>
      {lines.length === 0 ? (
        <div className={cn("px-4 py-5 sm:px-5", layout === "pane" && "min-h-0 flex-1")}>
          <div className="rounded-2xl bg-muted px-4 py-3.5 text-sm text-muted-foreground">
            {empty}
          </div>
        </div>
      ) : (
        <ol
          ref={scroller}
          aria-label="Messages"
          onScroll={(event) => {
            const el = event.currentTarget;
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
          }}
          className={cn(
            "relative flex flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5",
            layout === "pane" ? "min-h-0 flex-1" : "max-h-[440px]"
          )}
        >
          {items.map((item) => {
            switch (item.kind) {
              case "day":
                return <DayDivider key={item.key}>{item.label}</DayDivider>;
              case "new":
                return (
                  <DayDivider key={item.key} fresh>
                    New
                  </DayDivider>
                );
              case "update":
                return (
                  <UpdateLine
                    key={item.key}
                    body={item.line.body}
                    time={timeWords(item.line.created_at, thread.timezone)}
                  />
                );
              case "group":
                return (
                  <Group
                    key={item.key}
                    group={item}
                    thread={thread}
                    guestFirst={guestFirst}
                    sending={(m) => !saved.has(m.id)}
                  />
                );
            }
          })}
        </ol>
      )}

      {stopped ? (
        <div className="px-4 pb-3 sm:px-5">
          <RetryPill onRetry={() => window.location.reload()}>Live updates stopped</RetryPill>
        </div>
      ) : null}

      <ChatComposer
        placeholder={
          thread.side === "guest" ? "Write a message" : `Write to ${guestFirst ?? "the guest"}`
        }
        onSend={send}
      />
    </div>
  );
}

/** One writer's lines in a row, under one time. */
function Group({
  group,
  thread,
  guestFirst,
  sending,
}: {
  group: Extract<ThreadItem, { kind: "group" }>;
  thread: ChatThread;
  guestFirst: string | null;
  sending: (m: ChatMessageRow) => boolean;
}) {
  const mine = group.sender === MINE[thread.side];
  const first = group.lines[0];
  const last = group.lines[group.lines.length - 1];
  const time = sending(last) ? "Sending…" : timeWords(last.created_at, thread.timezone);

  // Who wrote it, by first name: the other side, and on the team's side a teammate.
  let name: string | null = null;
  if (group.sender === "GUEST" && !mine) {
    name = guestFirst ?? firstName(first.author_name) ?? "Guest";
  } else if (group.sender === "TEAM" && thread.side === "guest") {
    const writer = firstName(first.author_name);
    name = writer ? `${writer} · KOS Yachts` : "KOS Yachts";
  } else if (group.sender === "TEAM" && group.authorId !== thread.userId) {
    name = firstName(first.author_name) ?? "KOS Yachts";
  }

  const bubble =
    "max-w-[78%] whitespace-pre-wrap break-words rounded-[20px] px-4 py-2.5 text-[15px] leading-6";

  if (mine) {
    return (
      <li className="flex flex-col items-end gap-1">
        {name ? (
          <p className="px-1 text-xs font-semibold text-muted-foreground">{name}</p>
        ) : (
          <p className="sr-only">You</p>
        )}
        {group.lines.map((m) => (
          <p
            key={m.id}
            className={cn(
              bubble,
              "rounded-br-md bg-primary text-primary-foreground",
              sending(m) && "opacity-60"
            )}
          >
            {m.body}
          </p>
        ))}
        <p className="px-1 text-xs text-muted-foreground">{time}</p>
      </li>
    );
  }

  return (
    <li className="flex flex-col items-start gap-1">
      <p className="ml-9 px-1 text-xs font-semibold text-muted-foreground">{name}</p>
      {group.lines.map((m) => (
        <div key={m.id} className="flex w-full items-end gap-2">
          {m === last ? (
            <ChatAvatar team={group.sender === "TEAM"} name={thread.guestName} />
          ) : (
            <span aria-hidden className="w-7 shrink-0" />
          )}
          <p
            className={cn(
              bubble,
              "rounded-bl-md",
              thread.side === "guest" ? "bg-slate-100 text-slate-900" : "bg-muted text-foreground"
            )}
          >
            {m.body}
          </p>
        </div>
      ))}
      <p className="ml-9 px-1 text-xs text-muted-foreground">{time}</p>
    </li>
  );
}
