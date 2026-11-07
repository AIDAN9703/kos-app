"use client";

import {
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
} from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { Button } from "@/shared/components/ui/button";
import { Textarea } from "@/shared/components/ui/textarea";
import { cn } from "@/shared/lib/utils/general-utils";
import { markChatReadAction, sendChatMessageAction } from "../chat.actions";
import type { ChatMessageRow, ChatThread } from "../chat.types";
import { MESSAGE_MAX_LENGTH, messageBodySchema } from "../chat.validation";
import { isUnread, unreadSenders } from "../domain/unread";
import { sentWords } from "./chat-words";
import { Live, POLL_OPEN_MS, type Synced } from "./Live";

/**
 * A trip's messages (PORTALS 3.6, 9.3; the guest's trip page), live, the
 * same for the guest and the team: the lines, oldest at the top, then the
 * composer. The reader's side sits on the right, the other side's on the
 * left with who wrote it, and the trip's updates run across the middle in
 * small type. A sent message shows at once, faded, until it's saved.
 * Opening the thread, and each line that arrives while it's open, marks it
 * read for the reader's side. It has no frame of its own: the trip page's
 * Messages panel holds it.
 */
export function ThreadView({ thread, empty }: { thread: ChatThread; empty: string }) {
  return (
    <Live feed={thread} poll={POLL_OPEN_MS}>
      {(synced) => <Thread thread={thread} synced={synced} empty={empty} />}
    </Live>
  );
}

const MINE = { guest: "GUEST", team: "TEAM" } as const;

function Thread({
  thread,
  synced: { rows, settle, stopped },
  empty,
}: {
  thread: ChatThread;
  synced: Synced<ChatMessageRow>;
  empty: string;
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

  // Read: the newest line from the other side, once it's past this side's mark.
  const readMark = useRef(thread.readMark);
  const newestUnread = rows.find((m) => unreadSenders(thread.side).includes(m.sender));
  useEffect(() => {
    if (!newestUnread || !isUnread(newestUnread, thread.side, readMark.current)) return;
    readMark.current = newestUnread.created_at;
    void markChatReadAction({ tripId: thread.tripId, side: thread.side });
  }, [newestUnread, thread.side, thread.tripId]);

  // Keep the newest line in view.
  const scroller = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length]);

  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function send() {
    const body = messageBodySchema.safeParse(draft);
    if (!body.success) {
      setError(body.error.issues[0]?.message ?? null);
      return;
    }
    const message: ChatMessageRow = {
      id: crypto.randomUUID(),
      sender: MINE[thread.side],
      body: body.data,
      created_at: new Date(),
      author_user_id: null,
      author_name: null,
    };
    setDraft("");
    setError(null);
    startTransition(async () => {
      addSending(message);
      const result = await sendChatMessageAction({
        tripId: thread.tripId,
        side: thread.side,
        messageId: message.id,
        body: message.body,
      });
      if (!result.success) {
        // Unsent: the words go back in the box, unless something new is being written there.
        setDraft((current) => current || message.body);
        setError(result.error ?? "Couldn't send the message.");
        return;
      }
      if (result.data?.txid) await settle(result.data.txid);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter starts a new line.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  /** Who wrote a message, under it: not on the guest's own, which they know are theirs. */
  const byline = (m: ChatMessageRow) => {
    if (thread.side === "guest" && m.sender === "GUEST") return null;
    return m.author_name ?? (m.sender === "GUEST" ? thread.guestName : "KOS Yachts");
  };

  return (
    <div className="flex flex-col">
      {lines.length === 0 ? (
        <EmptyLine className="px-5 pb-5">{empty}</EmptyLine>
      ) : (
        <ol
          ref={scroller}
          aria-label="Messages"
          className="flex max-h-[60svh] min-h-40 flex-col gap-4 overflow-y-auto px-5 pb-5"
        >
          {lines.map((m) => {
            const when = sentWords(m.created_at, now, thread.timezone);
            if (m.sender === "UPDATE") {
              return (
                <li key={m.id} className="text-center text-xs text-muted-foreground">
                  <span className="font-medium text-foreground/80">{m.body}</span> · {when}
                </li>
              );
            }
            const mine = m.sender === MINE[thread.side];
            const sending = !saved.has(m.id);
            const by = byline(m);
            return (
              <li
                key={m.id}
                className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}
              >
                <p
                  className={cn(
                    "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm",
                    mine ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
                    sending && "opacity-60"
                  )}
                >
                  {m.body}
                </p>
                <p className="px-1 text-xs text-muted-foreground">
                  {by && !sending ? `${by} · ` : null}
                  {sending ? "Sending…" : when}
                </p>
              </li>
            );
          })}
        </ol>
      )}

      {stopped ? (
        <div className="px-5 pb-5">
          <RetryPill onRetry={() => window.location.reload()}>Live updates stopped</RetryPill>
        </div>
      ) : null}

      <form
        className="flex flex-col gap-3 border-t border-glass-border p-5"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Textarea
          aria-label="Message"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `chat-error-${thread.tripId}` : undefined}
          placeholder="Write a message"
          value={draft}
          maxLength={MESSAGE_MAX_LENGTH}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="flex items-center justify-end gap-3">
          {error ? (
            <p
              id={`chat-error-${thread.tripId}`}
              role="alert"
              className="mr-auto text-[13px] text-destructive"
            >
              {error}
            </p>
          ) : null}
          <Button type="submit" size="pill" disabled={draft.trim() === ""}>
            Send
          </Button>
        </div>
      </form>
    </div>
  );
}
