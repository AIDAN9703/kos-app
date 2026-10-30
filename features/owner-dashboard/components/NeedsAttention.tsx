import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import type { AttentionItem } from "../owner-insights";

/**
 * Needs attention (PORTALS 4.1, 9.10): problems only, one row each with the
 * one thing to do about it. Shown only when there are any. The rows follow
 * the panel's own width, not the screen's: in the Overview's rail the
 * button goes under the words; across a boat page it sits at the end.
 */
export function NeedsAttention({
  items,
  className,
}: {
  items: AttentionItem[];
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <GlassPanel title="Needs attention" className={className}>
      <ul className="@container -my-1 flex flex-col">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-col items-start gap-2.5 border-b border-glass-border py-3 first:pt-1 last:border-b-0 last:pb-1 @lg:flex-row @lg:items-center @lg:gap-4"
          >
            <p className="flex min-w-0 flex-1 items-start gap-2.5 text-[15px] font-medium text-foreground">
              <AlertTriangle
                aria-hidden
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  item.tone === "warning" ? "text-warning" : "text-muted-foreground"
                )}
              />
              {item.title}
            </p>
            <Button asChild variant="glass" size="pill-sm" className="ml-[26px] @lg:ml-0">
              <Link href={item.href}>
                {item.cta}
                <ChevronRight aria-hidden />
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
