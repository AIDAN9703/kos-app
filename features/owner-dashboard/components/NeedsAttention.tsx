import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import type { AttentionItem } from "../owner-insights";

/**
 * Needs attention (PORTALS 4.1, 9.10): problems only, each with the one
 * thing to do about it. Shown only when there are any.
 */
export function NeedsAttention({ items, className }: { items: AttentionItem[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <GlassPanel title="Needs attention" className={className}>
      <ul className="flex flex-col gap-2.5">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col items-start gap-3 rounded-2xl bg-glass-inset p-3.5 sm:flex-row sm:items-center">
            <p className="flex min-w-0 flex-1 items-center gap-2.5 font-semibold text-foreground">
              <AlertTriangle
                aria-hidden
                className={cn("size-4 shrink-0", item.tone === "warning" ? "text-warning" : "text-muted-foreground")}
              />
              {item.title}
            </p>
            <Link
              href={item.href}
              className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-glass-border bg-glass-strong px-4 text-sm font-semibold text-foreground transition-[filter] hover:brightness-125"
            >
              {item.cta}
              <ChevronRight aria-hidden className="size-4" />
            </Link>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
