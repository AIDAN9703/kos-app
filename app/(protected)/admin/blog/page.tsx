import { redirect } from "next/navigation";
import { withSearchParams } from "@/features/settings/domain/redirects";

/** The blog moved behind the gear: Settings > Blog (PORTALS 3.4). */
export default async function OldBlogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(withSearchParams("/admin/settings/blog", await searchParams));
}
