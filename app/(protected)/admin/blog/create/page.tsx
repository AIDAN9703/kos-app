import { redirect } from "next/navigation";
import { oldNewPostTarget } from "@/features/marketing/domain/old-addresses";

/** New post's old page: Marketing > Blog's New post (PORTALS 3.4), in one hop, with the query. */
export default async function OldCreateBlogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldNewPostTarget(await searchParams));
}
