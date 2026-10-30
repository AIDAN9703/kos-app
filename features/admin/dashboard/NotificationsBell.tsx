"use client";

import Link from "next/link";
import { Bell, Clock } from "lucide-react";
import { useNeedsYou } from "@/features/admin/hooks/useNeedsYou";
import { useNeedsYouScope } from "@/features/admin/hooks/useNeedsYouScope";
import { useNow } from "@/features/admin/hooks/useNow";
import { bellBadge, forViewer, groupNeedsYou, timeLeft } from "@/features/reports/domain/needs-you";
import type { NeedsYouRow } from "@/features/reports/today.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { circleClass } from "@/shared/admin/components/top-nav/controls";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils/general-utils";
import { GroupDot, KindChip } from "./needs-you-parts";

/** Rows the bell lists per group; the rest are on Today. */
const PER_GROUP = 6;

function BellRow({ row, now }: { row: NeedsYouRow; now: Date }) {
  const left = row.deadline ? timeLeft(row.at, now) : null;
  const external = row.href.startsWith("http");
  const body = (
    <>
      <KindChip kind={row.kind} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-foreground">
          {row.title}
        </span>
        {row.detail ? (
          <span className="block truncate text-xs text-muted-foreground">{row.detail}</span>
        ) : null}
      </span>
      {left ? (
        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums text-warning">
          <Clock className="size-3.5" aria-hidden />
          {left}
        </span>
      ) : null}
    </>
  );
  const className =
    "flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition-colors hover:bg-muted";
  return (
    <li>
      {external ? (
        <a href={row.href} target="_blank" rel="noopener noreferrer" className={className}>
          {body}
        </a>
      ) : (
        <Link href={row.href} className={className}>
          {body}
        </Link>
      )}
    </li>
  );
}

/**
 * The bell in the top bar: the Now and Today groups of Needs you, from the
 * same list as Today (one cache), with Today's Mine or Everyone. The badge
 * counts them, red when anything is in Now. Opening it reads the list again.
 * Its rows open the record; the buttons that do the job are on Today.
 *
 * In the broker portal (PORTALS 5.1, 3.3) the list is the broker's own
 * to-dos (the door gives only those), and with no Today page the bell is
 * the whole list: This week too, every row, no Mine or Everyone.
 */
export function NotificationsBell({ portal = "admin" }: { portal?: "admin" | "broker" }) {
  const broker = portal === "broker";
  const { data, isPending, isError, refetch } = useNeedsYou(undefined, portal);
  const now = useNow(data?.generatedAt ?? null);
  const [savedScope] = useNeedsYouScope(data?.viewerUserId);
  const scope = broker ? "everyone" : savedScope;
  const rows = data && now ? forViewer(data.rows, scope, data.viewerUserId) : [];
  const badge = now ? bellBadge(rows, now) : { count: 0, urgent: false };
  const groups = now
    ? broker
      ? groupNeedsYou(rows, now, Infinity)
      : groupNeedsYou(rows, now, PER_GROUP, ["now", "today"])
    : [];
  const more = groups.reduce((n, g) => n + g.more.length, 0);
  const later = rows.length - badge.count;

  return (
    <Popover onOpenChange={(open) => open && void refetch()}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={circleClass}
          aria-label={
            badge.count > 0
              ? `Needs you, ${badge.count} ${badge.count === 1 ? "item" : "items"}`
              : "Needs you"
          }
          title="Needs you"
        >
          <Bell />
          {badge.count > 0 ? (
            <span
              aria-hidden
              className={cn(
                "absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ring-2 ring-background",
                badge.urgent ? "bg-destructive text-white" : "bg-foreground text-background"
              )}
            >
              {badge.count > 9 ? "9+" : badge.count}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      {/* The overlay surface's 16px collision padding keeps it off a phone's edges. */}
      <PopoverContent
        align="end"
        sideOffset={10}
        className="w-[400px] max-w-[calc(100vw-2rem)] overflow-hidden p-0"
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <p className="text-sm font-semibold text-foreground">Needs you</p>
          {badge.count > 0 ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
              {badge.count}
            </span>
          ) : null}
          {scope === "mine" ? (
            <span className="ml-auto text-xs text-muted-foreground">Mine</span>
          ) : null}
        </div>

        {/* The states sit in the header's 16px inset, not against the popover's edge. */}
        {isPending ? (
          <EmptyLine className="px-4 py-5">Loading…</EmptyLine>
        ) : isError || !data ? (
          <div className="px-4 py-4">
            <RetryPill onRetry={() => void refetch()} />
          </div>
        ) : groups.length === 0 ? (
          <EmptyLine className="px-4 py-5">Nothing needs you right now.</EmptyLine>
        ) : (
          <div className="max-h-[440px] overflow-y-auto p-1.5">
            {groups.map((g) => (
              <section key={g.group} aria-label={g.label} className="py-1">
                <h3 className="flex items-center gap-2 px-2.5 py-1.5 text-xs font-semibold text-foreground/85">
                  <GroupDot group={g.group} />
                  {g.label}
                </h3>
                <ul>
                  {g.rows.map((r) => (
                    <BellRow key={r.id} row={r} now={now ?? data.generatedAt} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {broker ? null : (
          <Link
            href="/admin#needs-you"
            className="block border-t border-border px-4 py-3 text-center text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {more + later > 0 ? `Open Today · ${more + later} more` : "Open Today"}
          </Link>
        )}
      </PopoverContent>
    </Popover>
  );
}
