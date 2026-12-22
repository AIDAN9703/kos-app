import { redirect } from "next/navigation";
import { oldOwnerTarget, type OldParams } from "@/features/people/domain/old-addresses";

/** An owner's page is the owner face in the Directory now, with the query kept (PORTALS 3.4). */
export default async function OwnerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<OldParams>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldOwnerTarget(id, query));
}
