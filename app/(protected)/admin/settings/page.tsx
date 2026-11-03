import type { Metadata } from "next";
import { getPolicyForAdmin } from "@/features/app-settings/app-settings.data";
import { AdminSettingsClient } from "@/features/app-settings/components/AdminSettingsClient";

export const metadata: Metadata = { title: "Settings · Admin" };

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const { policy, canEdit } = await getPolicyForAdmin();
  return <AdminSettingsClient policy={policy} canEdit={canEdit} />;
}
