import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { adminHomeFor } from "@/shared/lib/constants/navigation-data";
import { can, requireStaffPortal } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Not part of your role · Admin" };

/**
 * Where an admin page sends staff whose role it isn't for (requirePage,
 * shared/lib/utils/auth-utils.ts): one narrow panel inside the admin's
 * shell, like the admin's Page not found, with the way back to their own
 * first page (adminHomeFor): the Dashboard, or Campaigns for Marketing.
 * The admin layout has already checked they're staff.
 */
export default async function NotForYourRolePage() {
  const { user } = await requireStaffPortal();
  const home = adminHomeFor((request) => can(user, request)) ?? {
    href: "/admin",
    label: "Dashboard",
  };
  return (
    <GlassPage>
      <EmptyState
        title="Not part of your role"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href={home.href}>Back to {home.label}</Link>
          </Button>
        }
      >
        This page is for another part of the KOS team. If you need it for your work, ask a super
        admin.
      </EmptyState>
    </GlassPage>
  );
}
