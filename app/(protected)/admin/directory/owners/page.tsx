import { redirect } from "next/navigation";
import { oldOwnersListTarget, type OldParams } from "@/features/people/domain/old-addresses";

/** /admin/directory/owners, the owner faces' parent: the Directory's Owners pill, with the query kept. */
export default async function OwnersPage({ searchParams }: { searchParams: Promise<OldParams> }) {
  redirect(oldOwnersListTarget(await searchParams));
}
