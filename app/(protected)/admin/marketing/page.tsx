import { redirect } from "next/navigation";
import { withSearchParams } from "@/features/settings/domain/redirects";
import { ADMIN_NOT_FOR_ROLE_HREF, marketingHomeFor } from "@/shared/lib/constants/navigation-data";
import { can, requireStaffPortal } from "@/shared/lib/utils/auth-utils";

/**
 * Marketing has no front page of its own: it opens on the viewer's first section (the Calendar;
 * Blog for a role with the blog alone), keeping the query. A role with none of it hears it isn't
 * part of theirs.
 */
export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireStaffPortal();
  const home = marketingHomeFor((request) => can(user, request));
  redirect(home ? withSearchParams(home, await searchParams) : ADMIN_NOT_FOR_ROLE_HREF);
}
