import { redirect } from "next/navigation";

/**
 * New boat is a sheet on the Boats list now (PORTALS wave 3). `owner`, when a
 * link gives one, is kept: the list filters on it and the sheet picks it.
 */
export default async function AdminCreateBoatPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { owner } = await searchParams;
  const query = new URLSearchParams({ new: "1" });
  if (typeof owner === "string" && owner.trim()) query.set("owner", owner.trim());
  redirect(`/admin/boats?${query.toString()}`);
}
