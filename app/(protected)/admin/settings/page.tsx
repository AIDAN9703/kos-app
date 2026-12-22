import type { Metadata } from "next";
import { getPolicyForAdmin } from "@/features/app-settings/app-settings.data";
import { AdminSettingsClient } from "@/features/app-settings/components/AdminSettingsClient";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Business rules · Settings · Admin" };

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.settings);
  const { policy, canEdit } = await getPolicyForAdmin();
  return <AdminSettingsClient policy={policy} canEdit={canEdit} />;
}
