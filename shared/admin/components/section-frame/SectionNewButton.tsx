"use client";

import Link from "next/link";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/shared/components/ui/button";

/**
 * A section's gold "New …" button (Settings, Marketing), in its GlassHeader `actions`
 * (inside SectionFrame): the words from sm, the round gold + of the list
 * pages (ListTitle) on a phone. A link (`href`) or a button (`onClick`,
 * with `busy` while it works).
 */
export function SectionNewButton({
  label,
  href,
  onClick,
  busy = false,
}: {
  /** "New post" */
  label: string;
  href?: string;
  onClick?: () => void;
  busy?: boolean;
}) {
  const icon = busy ? <Loader2 className="animate-spin" /> : <Plus />;
  // One of the two shows at a time (display: none hides the other from screen readers too).
  const round = { size: "icon", className: "rounded-full sm:hidden" } as const;
  const words = { size: "pill", className: "max-sm:hidden" } as const;
  if (href) {
    return (
      <>
        <Button asChild {...round}>
          <Link href={href} aria-label={label} title={label}>
            {icon}
          </Link>
        </Button>
        <Button asChild {...words}>
          <Link href={href}>
            {icon}
            {label}
          </Link>
        </Button>
      </>
    );
  }
  return (
    <>
      <Button
        type="button"
        {...round}
        aria-label={label}
        title={label}
        disabled={busy}
        onClick={onClick}
      >
        {icon}
      </Button>
      <Button type="button" {...words} disabled={busy} onClick={onClick}>
        {icon}
        {label}
      </Button>
    </>
  );
}
