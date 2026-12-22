import { redirect } from "next/navigation";
import { oldPersonTarget, type OldParams } from "@/features/people/domain/old-addresses";

/** A customer's page is their person page in the Directory now, with the query kept (PORTALS 3.4). */
export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<OldParams>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldPersonTarget(id, query));
}
