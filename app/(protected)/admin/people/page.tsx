import { redirect } from "next/navigation";
import { oldPeopleListTarget } from "@/features/people/domain/old-addresses";

/**
 * People is the Directory now (PORTALS 3.4). The old list's links (team
 * alerts, bookmarks) keep working: the Directory with every parameter, the
 * mailing list (?list=email) at Marketing > Mailing list and the old Staff
 * pill (?role=staff) at Settings > Workspace members. Never reuse /admin/people.
 */
export default async function OldPeoplePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldPeopleListTarget(await searchParams));
}
