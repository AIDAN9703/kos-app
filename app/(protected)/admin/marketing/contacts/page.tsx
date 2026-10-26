import { redirect } from "next/navigation";

/**
 * Marketing > Contacts is the People email list now (PORTALS 3.4). Its
 * search, list and status filters are kept ("?list=" was the list's name; it
 * is "?source=" there, since "?list=email" picks the view).
 */
export default async function MarketingContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { search, list, filter } = await searchParams;
  const query = new URLSearchParams({ list: "email" });
  if (typeof search === "string" && search.trim()) query.set("search", search.trim());
  if (typeof list === "string" && list.trim()) query.set("source", list.trim());
  if (typeof filter === "string" && filter) query.set("filter", filter);
  redirect(`/admin/people?${query.toString()}`);
}
