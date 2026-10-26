import { redirect } from "next/navigation";
import { withSearchParams } from "@/features/settings/domain/redirects";

/** Campaigns moved behind the gear: Settings > Campaigns (PORTALS 3.4). */
export default async function OldMarketingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(withSearchParams("/admin/settings/campaigns", await searchParams));
}
