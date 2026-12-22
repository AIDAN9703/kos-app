import Link from "next/link";
import type { ContactSummary } from "@/features/marketing/marketing.types";
import { GlassFigure, GlassPanel } from "@/shared/admin/components/glass";

/**
 * The mailing list at a glance, beside the campaigns: who a campaign can
 * reach, and changes still on their way to Resend. The list itself (and
 * importing one) is Marketing > Mailing list, which the title row links to.
 */
export function MarketingNumbers({ summary }: { summary: ContactSummary }) {
  const cells = [
    { label: "Subscribed", value: summary.subscribed },
    { label: "Unsubscribed", value: summary.unsubscribed },
    { label: "Waiting to sync", value: summary.pending, warn: summary.pending > 0 },
    { label: "Lists", value: summary.lists.length },
  ];
  return (
    <GlassPanel
      title="Mailing list"
      flush
      aside={
        <Link
          href="/admin/marketing/mailing-list"
          className="text-[13px] font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          Open list
        </Link>
      }
    >
      {/* Two by two, split by hairlines. */}
      <dl className="grid grid-cols-2 border-t border-glass-border">
        {cells.map((c) => (
          <GlassFigure
            key={c.label}
            label={c.label}
            value={
              <span className={c.warn ? "text-warning" : undefined}>
                {c.value.toLocaleString()}
              </span>
            }
            className="border-glass-border even:border-l [&:nth-child(n+3)]:border-t"
          />
        ))}
      </dl>
    </GlassPanel>
  );
}
