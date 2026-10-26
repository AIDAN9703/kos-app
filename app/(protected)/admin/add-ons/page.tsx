import { redirect } from "next/navigation";
import { withSearchParams } from "@/features/settings/domain/redirects";

/** Add-ons moved behind the gear: Settings > Add-ons (PORTALS 3.4). */
export default async function OldAddOnsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(withSearchParams("/admin/settings/add-ons", await searchParams));
}
