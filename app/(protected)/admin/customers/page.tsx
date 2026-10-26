import { redirect } from "next/navigation";

/** Customers are People now (PORTALS 3.4): the Guests pill, with the search kept. */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { search } = await searchParams;
  const query = new URLSearchParams({ role: "guest" });
  if (typeof search === "string" && search.trim()) query.set("search", search.trim());
  redirect(`/admin/people?${query.toString()}`);
}
