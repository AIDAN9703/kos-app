import type { Metadata } from "next";
import type { ReactNode } from "react";
import { MessageSquare } from "lucide-react";

import { NotificationsBell } from "@/features/admin/needs-you/NotificationsBell";
import { getChatRoot } from "@/features/chat/chat.data";
import { ChatRoot, UnreadCount } from "@/features/chat/components/ChatRoot";
import { showsClients } from "@/features/customers/clients.data";
import { AdminShell } from "@/shared/admin/components/AdminShell";
import { CommandBarProvider } from "@/shared/admin/components/command-bar/CommandBarProvider";
import { CircleLink } from "@/shared/admin/components/top-nav/controls";
import { SearchButton } from "@/shared/admin/components/top-nav/SearchButton";
import { BROKER_MESSAGES_HREF, portalsFor } from "@/shared/lib/constants/navigation-data";
import { QueryProvider } from "@/shared/lib/providers/QueryProvider";
import { requireBrokerPortal } from "@/shared/lib/utils/auth-utils";

// The template repeats the root layout's: a plain-string title here would
// reset it, and pages below the first level would lose "| KOS Yachts".
export const metadata: Metadata = {
  title: { default: "Broker portal", template: "%s | KOS Yachts" },
  robots: { index: false, follow: false },
};

/**
 * The broker portal (PORTALS 5.1): the admin area's shell with the broker's
 * pills (Trips, Clients, Calendar, Earnings; Clients only for a broker who
 * adds clients), then search (their own trips and leads), the bell with
 * their own to-dos, and Messages with the unread count of the trips
 * assigned to them. No + in the bar: New trip or lead is their one door,
 * and the Trips title's gold +, the Calendar's free days and ⌘K already
 * open it. Every read and action re-checks access in the doors.
 */
export default async function BrokerLayout({ children }: { children: ReactNode }) {
  const { user } = await requireBrokerPortal();
  const [clientsPill, chat] = await Promise.all([showsClients(), getChatRoot("assigned")]);

  return (
    <QueryProvider>
      <CommandBarProvider portal="broker" showsClients={clientsPill}>
        <ChatRoot {...chat}>
          <AdminShell
            portal="broker"
            user={{
              name: user.name,
              email: user.email,
              image: user.profileImage,
              portals: portalsFor(user),
              showsClients: clientsPill,
              isCaptain: user.isCaptain,
              isCrew: user.isCrew,
            }}
            actions={
              <>
                <SearchButton />
                <NotificationsBell portal="broker" />
                <CircleLink href={BROKER_MESSAGES_HREF} label="Messages">
                  <MessageSquare />
                  <UnreadCount corner />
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
