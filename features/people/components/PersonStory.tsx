"use client";

import { useState, type ReactNode } from "react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";

export interface PersonStoryTab {
  value: string;
  label: string;
  /** Shown dimmed after the pill's label ("Trips 4"). */
  count?: number;
  /** Right of the pills while this tab shows ("All 4"). */
  aside?: ReactNode;
  content: ReactNode;
}

/**
 * The person page's right column (PORTALS 9.7): one panel that shows their
 * Activity, or with a pill their Trips, Next 30 days or Assigned, each only
 * when it applies. With one tab it's a plain title. Like ActivityTimeline,
 * it's at most a screen tall from lg; each tab's content scrolls inside it
 * (ActivityStory, PanelScroll), so a long list never stretches the page.
 */
export function PersonStory({ tabs, initial }: { tabs: PersonStoryTab[]; initial: string }) {
  const [value, setValue] = useState(initial);
  const tab = tabs.find((t) => t.value === value) ?? tabs[0];
  const single = tabs.length === 1;
  return (
    <GlassPanel
      title={single ? tab.label : undefined}
      aside={single ? tab.aside : undefined}
      // ActivityTimeline's cap, so the person page's story reads like the lead's and the owner's.
      className="overflow-hidden [--glass-fade:var(--glass)] lg:max-h-[calc(100svh-8rem)]"
    >
      {single ? null : (
        <div className="flex items-center justify-between gap-3">
          <SegmentedPills
            size="sm"
            label="Show"
            options={tabs.map((t) => ({ value: t.value, label: t.label, count: t.count }))}
            value={tab.value}
            onChange={setValue}
            // Four pills on a phone scroll inside their track, beside the count.
            className="min-w-0 shrink"
          />
          <span className="shrink-0 whitespace-nowrap">{tab.aside}</span>
        </div>
      )}
      {tab.content}
    </GlassPanel>
  );
}
