import type { Metadata } from "next";

import {
  UnsubscribeForm,
  UnsubscribeOtherWays,
} from "@/features/marketing/components/public/UnsubscribeForm";
import { unsubscribeLinkWorks } from "@/features/marketing/unsubscribe.data";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
  // The address carries the link's token: the next page never sees it (as next.config.ts does
  // for the other token links).
  referrer: "no-referrer",
};

/**
 * Where the Unsubscribe link in the welcome email opens (rule 14.2). No sign-in. Opening it
 * changes nothing, since mail apps and scanners open links by themselves: the button does. It
 * never says whose link it is.
 */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-24">
      {unsubscribeLinkWorks(token) ? <UnsubscribeForm token={token} /> : <UnsubscribeOtherWays />}
    </div>
  );
}
