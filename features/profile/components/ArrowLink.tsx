import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";

interface ArrowLinkProps {
  href: string;
  children: ReactNode;
  /** "back" leads with a chevron ("My trips"); "forward" is a plain text link ("All trips"). */
  direction?: "forward" | "back";
  /** Layout only. */
  className?: string;
}

/**
 * A text link to another page. Forward, it's the link button with no arrow;
 * back, a small chevron before the label. Its tap area reaches 10px above
 * and below the line, so a finger gets 40px without the link taking room.
 */
export function ArrowLink({ href, children, direction = "forward", className }: ArrowLinkProps) {
  if (direction === "forward") {
    return (
      <Button asChild variant="link" size="sm" className={className}>
        <Link href={href}>{children}</Link>
      </Button>
    );
  }
  return (
    <Link
      href={href}
      className={cn(
        "relative inline-flex items-center gap-1 text-meta font-semibold underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-2.5 hover:underline",
        className
      )}
    >
      <ChevronLeft aria-hidden className="size-4" strokeWidth={1.75} />
      {children}
    </Link>
  );
}
