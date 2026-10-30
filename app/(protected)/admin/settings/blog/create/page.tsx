import BlogForm from "@/features/blog/components/BlogForm";
import { GlassPage } from "@/shared/admin/components/glass";

export default function CreateBlogPage() {
  return (
    <GlassPage>
      <BlogForm mode="create" header={{ title: "New post" }} />
    </GlassPage>
  );
}
