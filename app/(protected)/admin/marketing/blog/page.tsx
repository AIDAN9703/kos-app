import type { Metadata } from "next";
import { listPosts } from "@/features/blog/blog.data";
import { blogSearchParamsCache } from "@/features/blog/searchParams";
import { AdminBlogFilter } from "@/features/blog/components/admin/AdminBlogFilter";
import { AdminBlogTablePagination } from "@/features/blog/components/admin/AdminBlogTablePagination";
import { AdminBlogsTable } from "@/features/blog/components/admin/AdminBlogsTable";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import type { SearchParams } from "nuqs/server";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Blog · Marketing · Admin" };

/** Marketing > Blog: the news posts on the website. */
export default async function BlogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePage(...ADMIN_PAGE_ACCESS.blog);
  const params = await blogSearchParamsCache.parse(searchParams);

  const result = await listPosts({
    search: params.search || undefined,
    status: params.status ?? undefined,
    featured: params.featured ?? undefined,
    page: params.page,
    limit: params.limit,
  });

  return (
    <GlassPage fill>
      <SectionFrame area={ADMIN_MARKETING_AREA} fill>
        <AdminListShell
          toolbar={
            <>
              <GlassHeader
                title="Blog"
                actions={<SectionNewButton label="New post" href="/admin/marketing/blog/create" />}
              />
              <AdminBlogFilter />
            </>
          }
          pagination={
            <AdminBlogTablePagination
              totalCount={result.totalCount}
              totalPages={result.totalPages}
              page={result.page}
              limit={result.limit}
            />
          }
        >
          <AdminBlogsTable posts={result.posts} />
        </AdminListShell>
      </SectionFrame>
    </GlassPage>
  );
}
