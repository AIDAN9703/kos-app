"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useMemo, useOptimistic, useRef, useState } from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { cn } from "@/shared/lib/utils/general-utils";
import { personInitials } from "@/shared/lib/utils/people-display";
import { markChatReadAction, sendChatMessageAction } from "../chat.actions";
import type { ChatMessageRow, ChatThread } from "../chat.types";
import type { ChatSide } from "../domain/chat-access";
import { isUnread, unreadSenders } from "../domain/unread";
import { lineTime, readerClock } from "./chat-words";
import { ChatComposer } from "./ChatComposer";
import { DayDivider } from "./DayDivider";
import { Live, POLL_OPEN_MS, type Synced } from "./Live";
import { LiveStopped } from "./LiveStopped";
import { SafetyLine } from "./SafetyLine";
import { firstName, threadItems, type ThreadItem } from "./thread-items";
import { UpdateLine } from "./UpdateLine";

/**
 * A trip's messages, live, for the guest (the site's light theme) and the
 * team (the portals' dark glass) alike: the lines, oldest at the top, then
 * the composer, in a column at most 720px wide. The guest's thread opens
 * with the safety line. Days are named between the lines, and "New" sits
 * before the first line that was unread when it opened; opening scrolls
 * there, or to the newest line. One writer's lines in a row group under one
 * meta line (thread-items.ts): the reader's own on the right with the time,
 * the other side's on the left with the writer's name ("Ada · KOS Yachts"
 * for the guest) and an avatar by the last bubble. The trip's updates are
 * centred text. A sent message shows at once, faded, until it's saved.
 * Opening the thread, and each line that arrives while it's open, marks it
 * read for the reader's side; someone who only reads it (`writes` false:
 * Finance on the team's side) gets a line instead of the composer and
 * marks nothing read. The bubbles are the theme's tokens, light
 * greys on the site and dark ones in the portals.
 *
 * It fills its parent, the lines scrolling between a header and the composer
 * (Messages). `empty` is the sentence under "No messages yet".
 */
export function ThreadView({ thread, empty }: { thread: ChatThread; empty: string }) {
  return (
    <Live feed={thread} poll={POLL_OPEN_MS}>
      {(synced) => <ThreadBody thread={thread} synced={synced} empty={empty} layout="pane" />}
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
 * same live rows (TripMessagesPanel's "Awaiting reply"). `pane` fills its
 * parent; `panel` caps the lines at 440px (the staff trip page).
 */
export function ThreadBody({
  thread,
  synced: { rows, settle, stopped },
  empty,
  layout,
}: {
  thread: ChatThread;
  synced: Synced<ChatMessageRow>;
  empty: string;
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
  const clock = readerClock(thread.side, thread.timezone);
  const items = threadItems(lines, { newFrom, now, timeZone: clock });

  // Read: the newest line from the other side, once it's past this side's mark.
  const readMark = useRef(thread.readMark);
  const newestUnread = rows.find((m) => unreadSenders(thread.side).includes(m.sender));
  useEffect(() => {
    // Someone who only reads this side (Finance) leaves it unread for those who reply.
    if (!thread.writes) return;
    if (!newestUnread || !isUnread(newestUnread, thread.side, readMark.current)) return;
    readMark.current = newestUnread.created_at;
    void markChatReadAction({ tripId: thread.tripId, side: thread.side });
  }, [newestUnread, thread.side, thread.tripId, thread.writes]);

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

  // The guest's newest message came by text, so the team's answer goes back as one.
  const textsBack =
    thread.side === "team" &&
    thread.canText &&
    rows.find((m) => m.sender === "GUEST")?.by_text === true;

  async function send(body: string): Promise<string | null> {
    const message: ChatMessageRow = {
      id: crypto.randomUUID(),
      sender: MINE[thread.side],
      body,
      by_text: textsBack,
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
      <ol
        ref={scroller}
        aria-label="Messages"
        onScroll={(event) => {
          const el = event.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
        }}
        className={cn(
          "relative flex flex-col gap-6 overflow-y-auto overscroll-contain px-4 py-6 *:mx-auto *:w-full *:max-w-[720px] lg:px-8",
          layout === "pane" ? "min-h-0 flex-1" : "max-h-[440px]"
        )}
      >
        {thread.side === "guest" ? <SafetyLine /> : null}
        {lines.length === 0 ? (
          <li className="py-10 text-center">
            <p className="text-body font-semibold">No messages yet</p>
            <p className="mt-1 text-meta text-muted-foreground">{empty}</p>
          </li>
        ) : null}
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
                  time={lineTime(item.line.created_at, thread.side, thread.timezone)}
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

      {stopped ? <LiveStopped className="px-4 py-3 lg:px-8" /> : null}

      {thread.writes ? (
        <ChatComposer
          placeholder={
            thread.side === "guest" ? "Write a message…" : `Write to ${guestFirst ?? "the guest"}…`
          }
          onSend={send}
          // The team writes from the portals' glass panels.
          glass={thread.side === "team"}
          note={textsBack ? `Sends as a text to ${guestFirst ?? "the guest"}` : null}
        />
      ) : (
        <p className="border-t border-glass-border px-4 py-3 text-center text-meta text-muted-foreground lg:px-8">
          You can read these messages. Replying to guests isn&apos;t part of your role.
        </p>
      )}
    </div>
  );
}

/** One writer's lines in a row, under one meta line. */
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
  const time = sending(first)
    ? "Sending…"
    : lineTime(first.created_at, thread.side, thread.timezone);

  // Who wrote it, by first name: the other side, and on the team's side a teammate.
  let name: string | null = null;
  let org: string | null = null;
  if (group.sender === "GUEST" && !mine) {
    name = guestFirst ?? firstName(first.author_name) ?? "Guest";
  } else if (group.sender === "TEAM" && thread.side === "guest") {
    const writer = firstName(first.author_name);
    name = writer ?? "KOS Yachts";
    org = writer ? "KOS Yachts" : null;
  } else if (group.sender === "TEAM" && group.authorId !== thread.userId) {
    name = firstName(first.author_name) ?? "KOS Yachts";
  }

  const meta = (
    <p className={cn("text-caption text-muted-foreground", mine ? "text-right" : "ml-10")}>
      {name ? (
        <>
          <span className="font-semibold">{name}</span>
          {org ? ` · ${org}` : null}{" "}
        </>
      ) : (
        <span className="sr-only">You </span>
      )}
      {time}
      {thread.side === "team" && first.by_text ? " · Text message" : null}
    </p>
  );
  const bubble = (m: ChatMessageRow, side: string) => (
    <p
      key={m.id}
      className={cn(
        "max-w-[min(80%,36rem)] whitespace-pre-wrap break-words rounded-bubble px-4 py-2.5 text-body text-foreground",
        side,
        sending(m) && "opacity-60"
      )}
    >
      {m.body}
    </p>
  );

  if (mine) {
    return (
      <li className="flex flex-col gap-1">
        {meta}
        {group.lines.map((m) =>
          bubble(m, cn("self-end bg-bubble-mine", m === last && "rounded-br-md"))
        )}
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-1">
      {meta}
      {group.lines.map((m) => (
        <div key={m.id} className="flex items-end gap-2">
          {m === last ? (
            <SenderAvatar team={group.sender === "TEAM"} name={thread.guestName} />
          ) : (
            <span aria-hidden className="w-8 shrink-0" />
          )}
          {bubble(m, cn("bg-bubble", m === last && "rounded-bl-md"))}
        </div>
      ))}
    </li>
  );
}

/**
 * The 32px mark by the other side's last bubble: the KOS Yachts logo in a
 * hairline circle for the team (as the guest reads it), the guest's
 * initials for the team. Decorative: the meta line says who wrote it.
 */
function SenderAvatar({ team, name }: { team: boolean; name: string }) {
  return (
    <Avatar size="sm" aria-hidden>
      {team ? (
        <AvatarFallback tone="plain">
          <Image
            src="/icons/transparent-logo.png"
            alt=""
            width={20}
            height={20}
            className="size-5"
          />
        </AvatarFallback>
      ) : (
        <AvatarFallback>{personInitials(name)}</AvatarFallback>
      )}
    </Avatar>
  );
}
