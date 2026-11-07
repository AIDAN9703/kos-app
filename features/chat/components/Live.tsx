"use client";

import { createRealtimeClient, type SealedLiveQuery } from "@neon/realtime/client";
import { drizzleParsers } from "@neon/realtime-drizzle/client";
// Its build has no "use client" directive, so only client modules import it.
import { RealtimeProvider, useLiveQuery } from "@neon/realtime-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import superjson from "superjson";
import type { ApiResponse } from "@/shared/lib/types/api.types";
import type { ChatFeed, LiveRows } from "../chat.types";

/**
 * Live rows (ARCHITECTURE 7.1), with one switch. Where the environment has
 * Neon Realtime, the server sealed each query and the rows stay live here.
 * Where it hasn't, `live` is null and the rows are what the server read;
 * with `poll`, that one query is read again every so often (app/api/chat/rows),
 * never the rest of the page. Each chat write refreshes the page either way
 * (chat.actions.ts), so the server's rows are never behind for the person
 * who wrote, and they stand in until a stream is first live, if it never
 * comes up (an origin Realtime doesn't allow), and once it stops for good.
 */

/** The page's one Realtime client, around the frame (ChatRoot: its top bar and its pages). No URL, no Realtime. */
export function LiveRoot({ url, children }: { url: string | null; children: ReactNode }) {
  return url ? <Connected url={url}>{children}</Connected> : children;
}

function Connected({ url, children }: { url: string; children: ReactNode }) {
  // Made once per page load; it connects on the first subscribe. drizzleParsers decode
  // live rows as Drizzle decodes the server's, so times stay Dates.
  const [client] = useState(() => createRealtimeClient({ url, parsers: { ...drizzleParsers } }));
  return <RealtimeProvider client={client}>{children}</RealtimeProvider>;
}

export interface Synced<Row> {
  rows: readonly Row[];
  /** Resolves once a write's transaction is in `rows`: from the stream, or at once (the page was read again). */
  settle(txid: string): Promise<void>;
  /** Live updates stopped for good: only loading the page again restarts them. */
  stopped: boolean;
}

/** How long a sent message waits to come back on the live query. */
const SETTLE_MS = 10_000;

const settled = async () => {};

/** Without Realtime, how often an open thread or inbox is read again. */
export const POLL_OPEN_MS = 8_000;

/** Without Realtime, how often a frame's unread count is read again. */
export const POLL_COUNT_MS = 60_000;

/**
 * The rows of `feed`, live where they can be, for `children` to show. With
 * `poll` (milliseconds), a page with no stream reads the rows again that
 * often while it's on screen, and as soon as it's back on screen, so the
 * other side's messages still turn up.
 */
export function Live<Row>({
  feed,
  poll,
  children,
}: {
  feed: LiveRows<Row>;
  poll?: number;
  children: (synced: Synced<Row>) => ReactNode;
}) {
  if (!feed.live) {
    return poll ? (
      <Polled feed={feed} every={poll}>
        {children}
      </Polled>
    ) : (
      children({ rows: feed.rows, settle: settled, stopped: false })
    );
  }
  // Keyed on the query: a page read again for the same query keeps its subscription.
  return (
    <Subscribed key={feed.live.queryFingerprint} live={feed.live} feed={feed}>
      {children}
    </Subscribed>
  );
}

function Polled<Row>({
  feed,
  every,
  children,
}: {
  feed: LiveRows<Row>;
  every: number;
  children: (synced: Synced<Row>) => ReactNode;
}) {
  // The latest rows read here, and the server's they followed: once the server sends
  // newer ones (the page was read again after a write), those lead.
  const [read, setRead] = useState<{ after: Row[]; rows: Row[] } | null>(null);
  const { rows: initial, feed: which, userId } = feed;
  useEffect(() => {
    let current = true;
    const readAgain = async () => {
      if (document.visibilityState !== "visible") return;
      // Not read this time (offline, a deploy): the next one tries again.
      const rows = await readRows<Row>(userId, which).catch(() => null);
      if (current && rows) setRead({ after: initial, rows });
    };
    const timer = window.setInterval(readAgain, every);
    document.addEventListener("visibilitychange", readAgain);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", readAgain);
    };
  }, [initial, which, userId, every]);
  const rows = read?.after === initial ? read.rows : initial;
  return children({ rows, settle: settled, stopped: false });
}

function Subscribed<Row>({
  live,
  feed,
  children,
}: {
  live: SealedLiveQuery<Row>;
  feed: LiveRows<Row>;
  children: (synced: Synced<Row>) => ReactNode;
}) {
  // The first sealed query is kept: each server render sends a new object for the same
  // query, and the hook would subscribe again for each. Renewals go through refreshQuery.
  const [{ query, which, userId }] = useState({
    query: live,
    which: feed.feed,
    userId: feed.userId,
  });
  const refreshQuery = useCallback(() => renew<Row>(userId, which), [userId, which]);
  const initial = feed.rows;
  const { data, status, utils } = useLiveQuery(query, { initialData: initial, refreshQuery });
  // Once the stream has been live its rows lead, and the hook keeps them while it
  // reconnects. Before that, or once it stops for good, the server's latest rows do.
  const [wasLive, setWasLive] = useState(false);
  if (status === "live" && !wasLive) setWasLive(true);
  const stopped = status === "error";
  const streamed = wasLive && !stopped && data !== undefined;
  const settle = useCallback(
    // Not back in time (still reconnecting): the write is saved either way.
    async (txid: string) => {
      if (streamed) await utils.awaitTxId(txid, SETTLE_MS).catch(() => undefined);
    },
    [streamed, utils]
  );
  return children({ rows: streamed ? data : initial, settle, stopped });
}

let leaving = false;

/**
 * Asks app/api/chat for the page's query again, as the person it was
 * loaded for. Signed out, signed in as someone else, or no longer allowed:
 * a full page load shows why and drops the rows this page holds.
 */
async function ask(path: string, userId: string, feed: ChatFeed): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, feed }),
  });
  if ([401, 403, 404].includes(response.status) && !leaving) {
    leaving = true;
    window.location.reload();
  }
  if (!response.ok) throw new Error(`Messages couldn't be read again (${response.status}).`);
  return response.json();
}

/** The same query sealed again (app/api/chat/live). */
async function renew<Row>(userId: string, feed: ChatFeed): Promise<SealedLiveQuery<Row>> {
  return (await ask("/api/chat/live", userId, feed)) as SealedLiveQuery<Row>;
}

/** The same query's rows read again (app/api/chat/rows); superjson keeps their times as Dates. */
async function readRows<Row>(userId: string, feed: ChatFeed): Promise<Row[]> {
  const parsed = superjson.deserialize<ApiResponse<Row[]>>(
    (await ask("/api/chat/rows", userId, feed)) as Parameters<typeof superjson.deserialize>[0]
  );
  if (!parsed.success || !parsed.data) throw new Error(parsed.error ?? "No rows");
  return parsed.data;
}
