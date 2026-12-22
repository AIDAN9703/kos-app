import { redirect } from "next/navigation";
import { oldCustomersTarget } from "@/features/people/domain/old-addresses";

/** Customers are in the Directory now (PORTALS 3.4): the Guests pill, with the search kept. */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldCustomersTarget(await searchParams));
}
