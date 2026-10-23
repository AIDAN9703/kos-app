import type { ReactNode } from "react";

import { AdminShell } from "@/shared/admin/components/AdminShell";
import { QueryProvider } from "@/shared/lib/providers/QueryProvider";
import { requireBrokerPortal } from "@/shared/lib/utils/auth-utils";

/**
 * The broker portal: the admin area's shell with the broker's pages (their
 * trips and inquiries, plus the unassigned ones). Every read and action
 * re-checks access in the doors. No search, create menu or notifications:
 * those reach company-wide data.
 */
export default async function BrokerLayout({ children }: { children: ReactNode }) {
  const { user } = await requireBrokerPortal();

  return (
    <QueryProvider>
      <AdminShell portal="broker" user={{ name: user.name, email: user.email, image: user.profileImage }}>
        {children}
      </AdminShell>
    </QueryProvider>
  );
}
