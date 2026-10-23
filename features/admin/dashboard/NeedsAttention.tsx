"use client";

import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import {
  ATTENTION_GROUP_LABELS,
  attentionGroup,
  attentionSeverity,
  relativeTo,
  splitAttentionLabel,
  type AttentionGroup,
} from "@/features/admin/attention";
import type { AttentionItem } from "@/features/admin/dashboard.types";
import { SegmentedPills } from "@/shared/admin/filters";
import { Led } from "./attention-line";
import { Panel } from "./Panel";

type Group = "all" | AttentionGroup;

const GROUP_ORDER: AttentionGroup[] = ["money", "trips", "inquiries", "fleet"];

/**
 * Everything that needs a person, due-now first, then soonest, filterable by
 * area. The kind chips are neutral: the light says how urgent a line is.
 * `now` comes from the server render, so the lights match the page.
 */
export function NeedsAttention({ items, now, note }: { items: AttentionItem[]; now: Date; note?: string }) {
  const [group, setGroup] = useState<Group>("all");
  const ranked = items
    .map((item, index) => ({ item, index, severity: attentionSeverity(item, now), group: attentionGroup(item.flag) }))
    .sort((a, b) => b.severity - a.severity || a.index - b.index);
  const shown = group === "all" ? ranked : ranked.filter((r) => r.group === group);
  const dueNow = ranked.filter((r) => r.severity === 3).length;
  const count = (g: AttentionGroup) => ranked.filter((r) => r.group === g).length;

  return (
    <Panel
      title="Needs attention"
      count={items.length}
      note={note}
      actions={
        <>
          {dueNow > 0 && (
            <span className="rounded-full bg-destructive/15 px-2.5 py-1 text-xs font-medium tabular-nums text-destructive ring-1 ring-inset ring-destructive/30">
              {dueNow} due now
            </span>
          )}
          <SegmentedPills<Group>
            label="Area"
            size="sm"
            value={group}
            onChange={setGroup}
            options={[
              { value: "all", label: "All", count: items.length },
              ...GROUP_ORDER.filter((g) => count(g) > 0).map((g) => ({
                value: g,
                label: ATTENTION_GROUP_LABELS[g],
                count: count(g),
              })),
            ]}
          />
        </>
      }
      bodyClassName="max-h-[560px] overflow-y-auto"
    >
      {shown.length === 0 ? (
        <div className="flex items-center gap-2.5 px-5 py-10 text-sm text-muted-foreground">
          <Check className="size-4 text-success" />
          Nothing waiting here.
        </div>
      ) : (
        <ul className="p-2">
          {shown.map(({ item, severity }) => {
            const { kind, subject } = splitAttentionLabel(item.label);
            return (
              <li key={`${item.flag}-${item.href}-${item.at.getTime()}`}>
                <Link
                  href={item.href}
                  className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-glass-inset md:grid-cols-[8px_170px_minmax(0,1fr)_auto]"
                >
                  <Led severity={severity} />
                  <span className="hidden md:block">
                    <span className="inline-flex max-w-full items-center truncate rounded-full bg-glass-strong px-2 py-0.5 text-[11px] font-medium text-foreground/80 ring-1 ring-inset ring-glass-border">
                      {kind}
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{subject || kind}</span>
                    <span className="block truncate text-xs text-muted-foreground md:hidden">{kind}</span>
                  </span>
                  <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                    {relativeTo(item.at, now)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
