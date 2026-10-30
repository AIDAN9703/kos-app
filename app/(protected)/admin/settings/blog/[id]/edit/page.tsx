import { notFound } from "next/navigation";
import BlogForm from "@/features/blog/components/BlogForm";
import { BlogStatusChip } from "@/features/blog/components/admin/BlogStatusChip";
import { getPost } from "@/features/blog/blog.data";
import { BLOG_CATEGORY_LABELS } from "@/features/blog/blog.constants";
import { postHeadline } from "@/features/blog/components/admin/blog-words";
import { GlassPage } from "@/shared/admin/components/glass";

export default async function EditBlogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await getPost(id);
  if (!post) notFound();
  const views = post.viewCount ?? 0;

  return (
    <GlassPage>
      <BlogForm
        mode="edit"
        initialData={post}
        header={{
          title: postHeadline(post.title),
          meta: (
            <>
              <BlogStatusChip status={post.status} />
              <span>
                {BLOG_CATEGORY_LABELS[post.category]} · {views.toLocaleString()}{" "}
                {views === 1 ? "view" : "views"}
              </span>
            </>
          ),
        }}
      />
    </GlassPage>
  );
}
