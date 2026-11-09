import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { ProfileCard } from "@/features/profile/components/ProfileCard";

/** Help with this trip: message the team (the contact form during checkout), call, change or cancel, the Help Center. */
export function HelpCard({
  messagesHref,
  className,
}: {
  messagesHref: string;
  className?: string;
}) {
  return (
    <ProfileCard title="Need help?" className={className}>
      <ul className="-my-3 divide-y divide-slate-200/80">
        <li>
          <HelpLink href={messagesHref}>Message the team</HelpLink>
        </li>
        <li>
          <HelpLink href="tel:+13055218877">Call {KOS_CONTACT_PHONE}</HelpLink>
        </li>
        <li className="py-3">
          <p className="text-[15px] font-semibold text-primary">Change or cancel</p>
          <p className="mt-1 text-[13px] leading-5 text-slate-500">
            Message the team to change your date, time or guests. We&apos;ll tell you what&apos;s
            refundable before anything changes.
          </p>
          <ArrowLink href="/cancellation-policy" className="mt-2">
            Cancellation policy
          </ArrowLink>
        </li>
        <li>
          <HelpLink href="/faq">Help Center</HelpLink>
        </li>
      </ul>
    </ProfileCard>
  );
}

function HelpLink({ href, children }: { href: string; children: ReactNode }) {
  const className =
    "flex min-h-11 items-center justify-between gap-3 py-3 text-[15px] font-semibold text-primary underline-offset-4 hover:underline";
  const inner = (
    <>
      {children}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-slate-400" />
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
