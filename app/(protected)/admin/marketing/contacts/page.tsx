import { redirect } from "next/navigation";
import { oldContactsTarget } from "@/features/people/domain/old-addresses";

/**
 * Marketing > Contacts is Marketing > Mailing list now (PORTALS 3.4). Its
 * search, list and status filters are kept ("?list=" was the list's name; it
 * is "?source=" there).
 */
export default async function MarketingContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldContactsTarget(await searchParams));
}
