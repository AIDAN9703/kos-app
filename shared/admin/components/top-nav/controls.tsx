"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/shared/lib/utils/general-utils";

/** A frosted circle: the shape of every control on the right of the top bar. */
export const circleClass =
  "relative flex size-10 shrink-0 items-center justify-center rounded-full border border-glass-border bg-glass-strong text-foreground/85 outline-none transition-[color,filter] hover:text-foreground hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:brightness-125 [&_svg]:size-[18px]";

/** The current page's circle is gold, like the current page pill. */
const circleActiveClass =
  "border-transparent bg-primary text-primary-foreground hover:text-primary-foreground";

/** An icon link in a circle (Settings). Pass the icon as children. */
export function CircleLink({
  href,
  label,
  className,
  children,
}: {
  href: string;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      className={cn(circleClass, active && circleActiveClass, className)}
    >
      {children}
    </Link>
  );
}

/** A hairline between the daily controls and the settings ones. */
export function ControlsDivider() {
  return <span aria-hidden className="mx-1 hidden h-6 w-px bg-glass-border md:block" />;
}
