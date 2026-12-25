import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import Navigation from "@/shared/components/layouts/Navigation";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { getChatRoot } from "@/features/chat/chat.data";
import { ChatRoot } from "@/features/chat/components/ChatRoot";
import { ProfileShell } from "@/features/profile/components/ProfileShell";
import { getMyAccount } from "@/features/profile/profile.data";
import { getPlaces } from "@/features/search/places.data";
import { departmentLabel } from "@/features/users/user-roles.constants";

/**
 * /profile: the customer's own account area. The site's header, then the
 * section's own frame: its navigation, the page and a slim footer on the
 * white page (see ProfileShell). proxy.ts redirects visitors with no session
 * cookie. A stale cookie gets past it: the layout doesn't know the path, so
 * each page sends the visitor to sign in and back to it (requireSessionFor).
 * ChatRoot holds the guest's unread count for the avatar and the rail, and
 * the page's Neon Realtime connection where there is one.
 */
export default async function ProfileLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) return <>{children}</>;
  const [account, chat, places] = await Promise.all([
    getMyAccount(),
    getChatRoot("guest"),
    getPlaces(),
  ]);
  if (!account) redirect("/sign-in");

  return (
    <ChatRoot {...chat}>
      <Navigation places={places} />
      <ProfileShell
        account={account}
        roles={{
          isStaff: session.user.isStaff,
          isAdmin: session.user.isAdmin,
          isSuperAdmin: session.user.isSuperAdmin,
          department: departmentLabel(session.user.roles),
          isBroker: session.user.isBroker,
          isOwner: session.user.isOwner,
          isCaptain: session.user.isCaptain,
          isCrew: session.user.isCrew,
        }}
      >
        {children}
      </ProfileShell>
    </ChatRoot>
  );
}
