import { redirect } from "next/navigation";

/** New post moved behind the gear: Settings > Blog (PORTALS 3.4). */
export default function OldCreateBlogPage() {
  redirect("/admin/settings/blog/create");
}
