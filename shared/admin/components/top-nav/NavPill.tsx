import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * One page in the top bar: its icon and name in a pill, always labelled.
 * The current page is gold.
 */
export function NavPill({
  href,
  label,
  icon: Icon,
  active,
  featured = false,
  compact = false,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  /** The spotlight treatment (the Assistant): violet, with a slow sweep. */
  featured?: boolean;
  /** Narrower padding, for a row of more pills than fit comfortably. */
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-11 shrink-0 items-center gap-2 overflow-hidden rounded-full border text-sm font-medium whitespace-nowrap outline-none transition-[filter,box-shadow] duration-300 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
        compact ? "px-2.5" : "px-3",
        active
          ? "border-transparent bg-primary text-primary-foreground shadow-[0_8px_24px_-10px_var(--primary)]"
          : featured
            ? "kos-featured-nav border-violet-400/40 bg-linear-to-r from-violet-500/20 to-cyan-400/15 text-violet-100 hover:shadow-[0_0_24px_-8px_rgb(167_139_250)]"
            : "border-glass-border bg-glass-strong text-foreground/85 hover:text-foreground hover:brightness-125"
      )}
    >
      <Icon aria-hidden className={cn("size-[18px] shrink-0", featured && !active && "kos-featured-icon text-fuchsia-300")} />
      {label}
    </Link>
  );
}
