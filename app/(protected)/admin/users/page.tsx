import { redirect } from "next/navigation";

/** The old Users views, as People pills. */
const VIEW_TO_PEOPLE: Record<string, [string, string]> = {
  admin: ["role", "staff"],
  broker: ["role", "broker"],
  owner: ["role", "owner"],
  captain: ["role", "crew"],
  crew: ["role", "crew"],
  customer: ["role", "guest"],
  deactivated: ["deactivated", "true"],
};

/**
 * Users are People now (PORTALS 3.4). The search and the view are kept, and
 * "?newUser=true" (the old Add user) opens Add person.
 */
export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { search, view, newUser } = await searchParams;
  const query = new URLSearchParams();
  if (typeof search === "string" && search.trim()) query.set("search", search.trim());
  const pill = typeof view === "string" ? VIEW_TO_PEOPLE[view] : undefined;
  if (pill) query.set(pill[0], pill[1]);
  if (newUser === "true") query.set("new", "1");
  const qs = query.toString();
  redirect(qs ? `/admin/people?${qs}` : "/admin/people");
}
