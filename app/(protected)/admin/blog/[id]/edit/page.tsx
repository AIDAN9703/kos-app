import { redirect } from "next/navigation";
import { oldPostTarget } from "@/features/marketing/domain/old-addresses";

/** A post's old page: the post under Marketing > Blog (PORTALS 3.4), in one hop, with the query. */
export default async function OldEditBlogPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldPostTarget(id, query));
}
