import { redirect } from "next/navigation";
import { oldNewPostTarget } from "@/features/marketing/domain/old-addresses";

/** New post moved to the Marketing pill (2026-12-22): Marketing > Blog (PORTALS 3.4). */
export default async function OldSettingsCreatePostPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldNewPostTarget(await searchParams));
}
