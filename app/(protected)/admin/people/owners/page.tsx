import { redirect } from "next/navigation";
import { oldOwnersListTarget, type OldParams } from "@/features/people/domain/old-addresses";

/** The owner faces' old parent: the Directory's Owners pill, with the query kept (PORTALS 3.4). */
export default async function OldPeopleOwnersPage({
  searchParams,
}: {
  searchParams: Promise<OldParams>;
}) {
  redirect(oldOwnersListTarget(await searchParams));
}
