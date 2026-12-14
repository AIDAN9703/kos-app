import type { Metadata } from "next";
import { ReactNode } from "react";
import { MessageSquare, Settings } from "lucide-react";
import { getChatRoot } from "@/features/chat/chat.data";
import { ChatRoot, UnreadCount } from "@/features/chat/components/ChatRoot";
import { requireAdmin } from "@/shared/lib/utils/auth-utils";
import { QueryProvider } from "@/shared/lib/providers/QueryProvider";
import { AdminShell } from "@/shared/admin/components/AdminShell";
import { CommandBarProvider } from "@/shared/admin/components/command-bar/CommandBarProvider";
import { CircleLink, ControlsDivider } from "@/shared/admin/components/top-nav/controls";
import { SearchButton } from "@/shared/admin/components/top-nav/SearchButton";
import { QuickActions } from "@/shared/admin/components/top-nav/QuickActions";
import { NotificationsBell } from "@/features/admin/needs-you/NotificationsBell";
import {
  ADMIN_MESSAGES_HREF,
  ADMIN_SETTINGS_HREF,
  portalsFor,
} from "@/shared/lib/constants/navigation-data";

// The template repeats the root layout's: a plain-string title here would
// reset it, and pages below the first level would lose "| KOS Yachts".
export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | KOS Yachts" },
  robots: { index: false, follow: false },
};

/**
 * The admin area: the top bar (search, +, the bell, Messages with the
 * team's unread count, then the gear and the account; PORTALS 3.1) over
 * every admin page. Search (⌘K) and the New owner sheet live in
 * CommandBarProvider; ChatRoot holds the page's Neon Realtime connection,
 * where the environment has one, and the count.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  // Defense-in-depth: middleware checks admin too, but never rely on it alone.
  const { user } = await requireAdmin();
  const chat = await getChatRoot("team");

  return (
    <QueryProvider>
      <CommandBarProvider>
        <ChatRoot {...chat}>
          <AdminShell
            portal="admin"
            user={{
              name: user.name,
              email: user.email,
              image: user.profileImage,
              portals: portalsFor(user),
              isCaptain: user.isCaptain,
              isCrew: user.isCrew,
            }}
            actions={
              <>
                <SearchButton />
                <QuickActions />
                <NotificationsBell />
                <CircleLink href={ADMIN_MESSAGES_HREF} label="Messages">
                  <MessageSquare />
                  <UnreadCount corner />
                </CircleLink>
                <ControlsDivider />
                {/* Below md the gear is in the menu sheet. */}
                <CircleLink href={ADMIN_SETTINGS_HREF} label="Settings" className="hidden md:flex">
                  <Settings />
                </CircleLink>
              </>
            }
          >
            {children}
          </AdminShell>
        </ChatRoot>
      </CommandBarProvider>
    </QueryProvider>
  );
}
