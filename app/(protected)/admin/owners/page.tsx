import { redirect } from "next/navigation";
import { oldOwnersListTarget, type OldParams } from "@/features/people/domain/old-addresses";

/** Owners are in the Directory now (PORTALS 3.4): the Owners pill, with the query kept. */
export default async function OwnersPage({ searchParams }: { searchParams: Promise<OldParams> }) {
  redirect(oldOwnersListTarget(await searchParams));
}
