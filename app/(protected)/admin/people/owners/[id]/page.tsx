import { redirect } from "next/navigation";
import { oldOwnerTarget } from "@/features/people/domain/old-addresses";

/**
 * An owner face is in the Directory now (PORTALS 3.4). Team alerts about an
 * owner's payouts and bank link here, and a retry resends the stored link.
 */
export default async function OldOwnerFacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldOwnerTarget(id, query));
}
