import { redirect } from "next/navigation";
import { oldBlogTarget } from "@/features/marketing/domain/old-addresses";

/** The blog's old page: Marketing > Blog (PORTALS 3.4), in one hop, with the query. */
export default async function OldBlogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldBlogTarget(await searchParams));
}
