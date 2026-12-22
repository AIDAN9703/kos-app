import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * One page in the top bar, always labelled: flat until hovered, the primary
 * (gold for staff, navy for owners) when it's the current page. Its icon
 * shows from xl, where six fit beside the logo and the controls with room
 * to spare; between lg and xl the labels alone keep them on one row. A bar
 * with more than six (the admin's seven) joins the row from xl and shows
 * the icons from 2xl (`iconFrom`, PortalNav).
 */
export function NavPill({
  href,
  label,
  icon: Icon,
  active,
  iconFrom = "xl",
  className,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  /** Where its icon starts to show. */
  iconFrom?: "xl" | "2xl";
  className?: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-10 shrink-0 items-center gap-2 rounded-full px-3 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring xl:px-4",
        active
          ? "bg-primary font-semibold text-primary-foreground shadow-[0_10px_28px_-14px_var(--primary)]"
          : "font-medium text-foreground/80 hover:bg-glass-strong hover:text-foreground",
        className
      )}
    >
      <Icon
        aria-hidden
        className={cn("hidden size-4 shrink-0", iconFrom === "2xl" ? "2xl:block" : "xl:block")}
      />
      {label}
    </Link>
  );
}
