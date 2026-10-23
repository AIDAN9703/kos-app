"use client";

import Link from "next/link";
import { Bell, Check } from "lucide-react";
import { attentionSeverity, relativeTo, splitAttentionLabel } from "@/features/admin/attention";
import { useNotifications } from "@/features/admin/hooks/useNotifications";
import { circleClass } from "@/shared/admin/components/top-nav/controls";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils/general-utils";
import { Led } from "./attention-line";

/**
 * The bell in the top bar: the desk's Needs attention. The badge counts it
 * (red when anything is due now); opening it refreshes the list.
 */
export function NotificationsBell() {
  const { data, isPending, isError, refetch } = useNotifications();
  const now = new Date();

  return (
    <Popover onOpenChange={(open) => open && void refetch()}>
      <PopoverTrigger asChild>
        <button type="button" className={circleClass} aria-label="Notifications" title="Notifications">
          <Bell />
          {data && data.total > 0 && (
            <span
              className={cn(
                "absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ring-2 ring-background",
                data.urgent > 0 ? "bg-destructive text-white" : "bg-primary text-primary-foreground"
              )}
            >
              {data.total > 9 ? "9+" : data.total}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} className="w-[380px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl p-0">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <p className="text-sm font-semibold text-foreground">Needs attention</p>
          {data && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
              {data.total}
            </span>
          )}
          {data && data.urgent > 0 && (
            <span className="ml-auto rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-medium text-destructive">
              {data.urgent} due now
            </span>
          )}
        </div>

        {isPending ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Loading…</p>
        ) : isError || !data ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Couldn&apos;t load this. Try again in a moment.</p>
        ) : data.items.length === 0 ? (
          <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <Check className="size-4 text-success" />
            Nothing waiting.
          </p>
        ) : (
          <ul className="max-h-[420px] overflow-y-auto p-1.5">
            {data.items.map((item) => {
              const { kind, subject } = splitAttentionLabel(item.label);
              return (
                <li key={`${item.flag}-${item.href}-${item.at.getTime()}`}>
                  <Link
                    href={item.href}
                    className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-muted"
                  >
                    <Led severity={attentionSeverity(item, now)} />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-foreground">{subject || kind}</span>
                      <span className="block truncate text-xs text-muted-foreground">{kind}</span>
                    </span>
                    <span className="whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
                      {relativeTo(item.at, now)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <Link
          href="/admin"
          className="block border-t border-border px-4 py-2.5 text-center text-xs font-medium text-primary-strong transition-colors hover:bg-muted"
        >
          Open the dashboard
        </Link>
      </PopoverContent>
    </Popover>
  );
}
