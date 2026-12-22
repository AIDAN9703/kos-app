import { redirect } from "next/navigation";
import { oldPersonTarget } from "@/features/people/domain/old-addresses";

/** A person page is in the Directory now (PORTALS 3.4), with "?promote=" and the rest kept. */
export default async function OldPersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldPersonTarget(id, query));
}
