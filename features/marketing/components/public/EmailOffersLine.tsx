import Link from "next/link";

import { OFFERS_LINES, type OffersLine } from "@/features/marketing/domain/email-words";
import { cn } from "@/shared/lib/utils/general-utils";

const PAGES: Record<string, string> = {
  Terms: "/terms-of-service",
  "Privacy Policy": "/privacy",
};

/**
 * The plain line that tells someone giving their email that they'll get
 * offers and news by email (rule 14.2). It goes right by the form's button,
 * always in view, never behind a link or a tick. Every public form that asks
 * for an email shows it (offers-line.test.tsx keeps count). `newTab` keeps a
 * half-made booking open behind the terms.
 */
export function EmailOffersLine({
  line,
  newTab = false,
  className,
}: {
  line: OffersLine;
  newTab?: boolean;
  className?: string;
}) {
  return (
    <p className={cn("text-meta text-muted-foreground", className)}>
      {OFFERS_LINES[line].split(/(Terms|Privacy Policy)/).map((part) =>
        PAGES[part] ? (
          <Link
            key={part}
            href={PAGES[part]}
            target={newTab ? "_blank" : undefined}
            className="font-medium text-primary underline underline-offset-2"
          >
            {part}
          </Link>
        ) : (
          part
        )
      )}
    </p>
  );
}
