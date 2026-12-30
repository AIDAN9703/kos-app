import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { withCallback } from "@/features/auth/client/safe-redirect";
import { AuthFrame } from "@/features/auth/components/AuthFrame";
import { CompleteAccountPanel } from "@/features/auth/components/CompleteAccountPanel";
import { afterSignInPath, mustCompleteAccount } from "@/features/auth/landing";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";

export const metadata: Metadata = {
  title: "Complete your account",
  robots: { index: false, follow: false },
};

type Param = string | string[] | undefined;

/**
 * The one step between signing in and everything else, for a guest whose
 * account lacks a name or a phone number (mustCompleteAccount): every way in
 * ends at /after-sign-in, which sends them here, keeping the page asked for
 * (?callbackUrl=). They give what's missing, once, and go on. Anyone with
 * nothing to give is sent straight on; nobody signed out sees it. Outside the
 * (auth) group, whose layout sends a signed-in visitor away.
 */
export default async function CompleteAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: Param }>;
}) {
  const asked = parseStringParam((await searchParams).callbackUrl);
  const session = await getSession();
  if (!session) redirect(withCallback("/sign-in", asked));
  const { firstName, lastName, phoneNumber } = session.user;
  if (!mustCompleteAccount(session.user)) redirect(afterSignInPath(session.user, asked));

  return (
    <AuthFrame>
      <CompleteAccountPanel
        account={{ firstName, lastName, phoneNumber }}
        callbackUrl={asked ?? undefined}
      />
    </AuthFrame>
  );
}
