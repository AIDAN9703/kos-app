import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { ArrowLink } from "@/features/profile/components/ArrowLink";

/**
 * Help with this trip, under the price card with no box: message the team
 * (the team's email and phone during checkout), call, the Help Center, then how to
 * change or cancel.
 */
export function HelpCard({
  messagesHref,
  className,
}: {
  messagesHref: string;
  /** Layout only. */
  className?: string;
}) {
  return (
    <section aria-labelledby="trip-help" className={className}>
      <h2 id="trip-help" className="text-meta font-semibold text-muted-foreground">
        Need help?
      </h2>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        <li>
          <HelpLink href={messagesHref}>Message the team</HelpLink>
        </li>
        <li>
          <HelpLink href="tel:+13055218877">Call {KOS_CONTACT_PHONE}</HelpLink>
        </li>
        <li>
          <HelpLink href="/faq">Help Center</HelpLink>
        </li>
      </ul>
      <p className="mt-4 text-meta text-muted-foreground">
        <span className="font-semibold text-foreground">Change or cancel.</span> Message the team to
        change your date, time or guests. We&apos;ll tell you what&apos;s refundable before anything
        changes.
      </p>
      <ArrowLink href="/cancellation-policy" className="mt-1">
        Cancellation policy
      </ArrowLink>
    </section>
  );
}

function HelpLink({ href, children }: { href: string; children: ReactNode }) {
  const className =
    "flex h-12 items-center justify-between gap-3 text-body transition-colors duration-150 hover:underline";
  const inner = (
    <>
      {children}
      <ChevronRight
        aria-hidden
        className="size-5 shrink-0 text-muted-foreground"
        strokeWidth={1.75}
      />
    </>
  );
  return href.startsWith("tel:") ? (
    <a href={href} className={className}>
      {inner}
    </a>
  ) : (
    <Link href={href} className={className}>
      {inner}
    </Link>
  );
}
