import type { ReactNode } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";

import { NotificationsBell } from "@/features/admin/dashboard/NotificationsBell";
import { AdminShell } from "@/shared/admin/components/AdminShell";
import { CommandBarProvider } from "@/shared/admin/components/command-bar/CommandBarProvider";
import { circleClass } from "@/shared/admin/components/top-nav/controls";
import { SearchButton } from "@/shared/admin/components/top-nav/SearchButton";
import { BROKER_QUICK_ACTIONS, portalsFor } from "@/shared/lib/constants/navigation-data";
import { QueryProvider } from "@/shared/lib/providers/QueryProvider";
import { requireBrokerPortal } from "@/shared/lib/utils/auth-utils";

/**
 * The broker portal (PORTALS 5.1): the admin area's shell with the broker's
 * three pills (Trips, Calendar, Earnings), then search (their own trips and
 * leads), + (New trip or lead, their one door, so a link, not a menu) and
 * the bell with their own to-dos. Every read and action re-checks access in
 * the doors.
 */
export default async function BrokerLayout({ children }: { children: ReactNode }) {
  const { user } = await requireBrokerPortal();
  const [newTrip] = BROKER_QUICK_ACTIONS;

  return (
    <QueryProvider>
      <CommandBarProvider portal="broker">
        <AdminShell
          portal="broker"
          user={{
            name: user.name,
            email: user.email,
            image: user.profileImage,
            portals: portalsFor(user),
          }}
          actions={
            <>
              <SearchButton />
              <Link
                href={newTrip.href}
                aria-label={newTrip.label}
                title={newTrip.label}
                className={circleClass}
              >
                <Plus />
              </Link>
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
