import { redirect } from "next/navigation";
import { oldUsersTarget } from "@/features/people/domain/old-addresses";

/**
 * Users are in the Directory now (PORTALS 3.4). The search and the view are
 * kept, as a Directory pill, and "?newUser=true" (the old Add user) opens
 * Add person. The Admins view is KOS's own staff, which Settings > Workspace members lists.
 */
export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldUsersTarget(await searchParams));
}
