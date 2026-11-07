import type { Metadata } from "next";
import type { ReactNode } from "react";

import { NotificationsBell } from "@/features/admin/dashboard/NotificationsBell";
import { showsClients } from "@/features/customers/clients.data";
import { AdminShell } from "@/shared/admin/components/AdminShell";
import { CommandBarProvider } from "@/shared/admin/components/command-bar/CommandBarProvider";
import { SearchButton } from "@/shared/admin/components/top-nav/SearchButton";
import { portalsFor } from "@/shared/lib/constants/navigation-data";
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
 * adds clients), then search (their own trips and leads) and the bell with
 * their own to-dos. No + in the bar: New trip or lead is their one door, and
 * the Trips title's gold +, the Calendar's free days and ⌘K already open it.
 * Every read and action re-checks access in the doors.
 */
export default async function BrokerLayout({ children }: { children: ReactNode }) {
  const { user } = await requireBrokerPortal();
  const clientsPill = await showsClients();

  return (
    <QueryProvider>
      <CommandBarProvider portal="broker" showsClients={clientsPill}>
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
            </>
          }
        >
          {children}
        </AdminShell>
      </CommandBarProvider>
    </QueryProvider>
  );
}
