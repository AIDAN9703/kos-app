import { redirect } from "next/navigation";
import { withSearchParams } from "@/features/settings/domain/redirects";
import { ADMIN_MARKETING_SECTIONS, marketingHomeFor } from "@/shared/lib/constants/navigation-data";
import { can, requireStaffPortal } from "@/shared/lib/utils/auth-utils";

/**
 * Marketing, the last pill (PORTALS 3.3), has no page of its own: it opens
 * the viewer's first section (Campaigns for everyone who has one), keeping
 * the query. An old /admin/marketing link (Campaigns, before 2026-12-21)
 * lands there too. A role with no section is sent to the first one, whose
 * own requirePage says it isn't part of their role.
 */
export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireStaffPortal();
  const home =
    marketingHomeFor((request) => can(user, request)) ?? ADMIN_MARKETING_SECTIONS[0].href;
  redirect(withSearchParams(home, await searchParams));
}
