import { redirect } from "next/navigation";
import { oldBlogTarget } from "@/features/marketing/domain/old-addresses";

/** The blog moved to the Marketing pill (2026-12-22): Marketing > Blog (PORTALS 3.4). */
export default async function OldSettingsBlogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldBlogTarget(await searchParams));
}
