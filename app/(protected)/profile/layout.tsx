import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import Navigation from "@/shared/components/layouts/Navigation";
import Footer from "@/shared/components/layouts/Footer";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { getChatRoot } from "@/features/chat/chat.data";
import { ChatRoot } from "@/features/chat/components/ChatRoot";
import { ProfileShell } from "@/features/profile/components/ProfileShell";
import { getMyAccount } from "@/features/profile/profile.data";

/**
 * /profile — the customer's own account area. Same site header and footer as
 * the rest of kosyachts.com; the section's own navigation sits beside the
 * content (see ProfileShell). proxy.ts redirects visitors with no session
 * cookie. A stale cookie gets past it: the layout doesn't know the path, so
 * each page sends the visitor to sign in and back to it (requireSessionFor).
 * ChatRoot holds the guest's unread count for the avatar and the rail, and
 * the page's Neon Realtime connection where there is one.
 */
export default async function ProfileLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) return <>{children}</>;
  const [account, chat] = await Promise.all([getMyAccount(), getChatRoot("guest")]);
  if (!account) redirect("/sign-in");

  return (
    <ChatRoot {...chat}>
      <Navigation />
      <ProfileShell
        account={account}
        roles={{
          isAdmin: session.user.isAdmin,
          isSuperAdmin: session.user.isSuperAdmin,
          isBroker: session.user.isBroker,
          isOwner: session.user.isOwner,
          isCaptain: session.user.isCaptain,
          isCrew: session.user.isCrew,
        }}
      >
        {children}
      </ProfileShell>
      <Footer />
    </ChatRoot>
  );
}
