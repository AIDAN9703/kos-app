import type { Metadata } from "next";
import BlogForm from "@/features/blog/components/BlogForm";
import { GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "New post · Marketing · Admin" };

export default async function CreateBlogPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.blog);
  return (
    <GlassPage>
      <BlogForm mode="create" header={{ title: "New post" }} />
    </GlassPage>
  );
}
