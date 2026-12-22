"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/shared/lib/utils/general-utils";

/** A frosted circle: the shape of every control on the right of the top bar. */
export const circleClass =
  "relative flex size-10 shrink-0 items-center justify-center rounded-full border border-glass-border bg-glass-strong text-foreground/85 outline-none transition-colors hover:bg-glass-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-glass-hover data-[state=open]:text-foreground [&_svg]:size-[18px]";

/** The current page's circle is the primary, like the current page pill. */
const circleActiveClass =
  "border-transparent bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground";

/**
 * An icon link in a circle (Messages, Settings). Pass the icon as children,
 * and any corner count after it: its screen-reader words join the label, so
 * the label is text in the link rather than an aria-label, which would hide them.
 */
export function CircleLink({
  href,
  label,
  within = href,
  className,
  children,
}: {
  href: string;
  label: string;
  /** The path whose pages light it (the gear: every settings section, whichever it opens). */
  within?: string;
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const active = pathname === within || pathname.startsWith(`${within}/`);
  return (
    <Link
      href={href}
      title={label}
      aria-current={active ? "page" : undefined}
      className={cn(circleClass, active && circleActiveClass, className)}
    >
      <span className="sr-only">{label}</span>
      {children}
    </Link>
  );
}

/** A hairline between the daily controls and the settings ones. */
export function ControlsDivider() {
  return <span aria-hidden className="mx-1 hidden h-6 w-px bg-glass-border md:block" />;
}
