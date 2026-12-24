import type { Metadata } from "next";
import { ReactNode } from "react";
import { MessageSquare, Settings, Sparkles } from "lucide-react";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { getChatRoot } from "@/features/chat/chat.data";
import type { ChatRootData } from "@/features/chat/chat.types";
import { ChatRoot, UnreadCount } from "@/features/chat/components/ChatRoot";
import { can, requireStaffPortal } from "@/shared/lib/utils/auth-utils";
import { QueryProvider } from "@/shared/lib/providers/QueryProvider";
import { AdminAccessProvider } from "@/shared/admin/components/AdminAccess";
import { AdminShell } from "@/shared/admin/components/AdminShell";
import { CommandBarProvider } from "@/shared/admin/components/command-bar/CommandBarProvider";
import { CircleLink, ControlsDivider } from "@/shared/admin/components/top-nav/controls";
import { SearchButton } from "@/shared/admin/components/top-nav/SearchButton";
import { QuickActions } from "@/shared/admin/components/top-nav/QuickActions";
import { NotificationsBell } from "@/features/admin/needs-you/NotificationsBell";
import {
  ADMIN_BELL_ACCESS,
  ADMIN_MESSAGES_ACCESS,
  ADMIN_MESSAGES_HREF,
  ADMIN_SETTINGS_HREF,
  mayAny,
  portalsFor,
  settingsHomeFor,
  type MayDo,
} from "@/shared/lib/constants/navigation-data";

// The template repeats the root layout's: a plain-string title here would
// reset it, and pages below the first level would lose "| KOS Yachts".
export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | KOS Yachts" },
  robots: { index: false, follow: false },
};

/** No team inbox to count: a frame without the count, and without a read that would be refused. */
const NO_CHAT: ChatRootData = { realtimeUrl: null, unread: null };

/**
 * The admin area: the top bar (search, +, the bell, the KOS Agent, Messages with
 * the team's unread count, then the gear and the account; PORTALS 3.1) over
 * every admin page. Search (⌘K) and the New owner sheet live in
 * CommandBarProvider; ChatRoot holds the page's Neon Realtime connection,
 * where the environment has one, and the count.
 *
 * The bar follows the viewer's permissions (PORTALS 3.3): the pills, the +
 * items, search's rows and the gear's tabs are filtered in the browser from
 * the same roles (AdminAccessProvider, useAdminCan); the bell, the KOS
 * Agent, Messages and the gear here. Each shows only to a role that may open what it leads to.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  // Staff only (portal:admin). The proxy checks it too, but never rely on it alone; the
  // doors under it check each permission for themselves.
  const { user } = await requireStaffPortal();
  const may: MayDo = (request) => can(user, request);
  const showsBell = mayAny(may, ADMIN_BELL_ACCESS);
  const showsAgent = mayAny(may, ADMIN_PAGE_ACCESS.assistant);
  const showsMessages = mayAny(may, ADMIN_MESSAGES_ACCESS);
  // The gear opens the role's first settings section (Business rules); Marketing has no gear.
  const settingsHref = settingsHomeFor(may);
  const chat = showsMessages ? await getChatRoot("team") : NO_CHAT;

  return (
    <QueryProvider>
      <AdminAccessProvider roles={user.roles}>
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
                  {showsBell ? <NotificationsBell /> : null}
                  {showsAgent ? (
                    // Below md it's in the account menu.
                    <CircleLink
                      href="/admin/assistant"
                      label="KOS Agent"
                      className="hidden md:flex"
                    >
                      <Sparkles />
                    </CircleLink>
                  ) : null}
                  {showsMessages ? (
                    <CircleLink href={ADMIN_MESSAGES_HREF} label="Messages">
                      <MessageSquare />
                      <UnreadCount corner />
                    </CircleLink>
                  ) : null}
                  {settingsHref ? (
                    <>
                      <ControlsDivider />
                      {/* Below md the gear is in the menu sheet. */}
                      <CircleLink
                        href={settingsHref}
                        within={ADMIN_SETTINGS_HREF}
                        label="Settings"
                        className="hidden md:flex"
                      >
                        <Settings />
                      </CircleLink>
                    </>
                  ) : null}
                </>
              }
            >
              {children}
            </AdminShell>
          </ChatRoot>
        </CommandBarProvider>
      </AdminAccessProvider>
    </QueryProvider>
  );
}
