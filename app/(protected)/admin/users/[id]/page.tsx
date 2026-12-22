import { redirect } from "next/navigation";
import { oldPersonTarget, type OldParams } from "@/features/people/domain/old-addresses";

/**
 * A user's page is their person page in the Directory, with the query kept;
 * it resolves to their customer id when they have one (PORTALS 3.4).
 */
export default async function UserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<OldParams>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldPersonTarget(id, query));
}
