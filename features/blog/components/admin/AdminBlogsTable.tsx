"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { createColumnHelper } from "@tanstack/react-table";
import { FileText } from "lucide-react";
import type { BlogListItem } from "@/features/blog/blog.types";
import { BLOG_CATEGORY_LABELS } from "@/features/blog/blog.constants";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { Badge } from "@/shared/components/ui/badge";
import { BLOG_PATH, postDate, postHeadline } from "./blog-words";
import { BlogStatusChip } from "./BlogStatusChip";

const columnHelper = createColumnHelper<BlogListItem>();

/** Columns a phone leaves out: there, a post's status and date are under its title. */
const FROM_SM = { headerClassName: "hidden sm:table-cell", cellClassName: "hidden sm:table-cell" };
const FROM_MD = {
  headerClassName: "hidden md:table-cell",
  cellClassName: "hidden md:table-cell",
};

/** Whether every post shown has the same value: a column of it would say nothing. */
const allSame = (posts: BlogListItem[], value: (post: BlogListItem) => unknown) =>
  posts.every((post) => value(post) === value(posts[0]));

/**
 * The posts list. A row opens the post, where every change is made.
 * Category and Author show only when the posts shown differ in them (today
 * every post is Company News by KOS Team).
 */
export function AdminBlogsTable({ posts }: { posts: BlogListItem[] }) {
  const router = useRouter();
  const columnVisibility = useMemo(
    () => ({
      category: !allSame(posts, (p) => p.category),
      author: !allSame(posts, (p) => p.author || null),
    }),
    [posts]
  );

  const columns = useMemo(
    () => [
      columnHelper.accessor("title", {
        id: "post",
        header: "Post",
        cell: ({ row }) => {
          const post = row.original;
          return (
            <div className="flex items-center gap-3 sm:max-w-[26rem] xl:max-w-[36rem]">
              <div className="h-9 w-14 shrink-0 overflow-hidden rounded-lg bg-glass-inset ring-1 ring-glass-border">
                {post.featuredImage ? (
                  <Image
                    src={post.featuredImage}
                    alt={post.imageAlt || postHeadline(post.title)}
                    width={56}
                    height={36}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <span className="line-clamp-2 text-sm font-medium whitespace-normal text-foreground sm:line-clamp-1">
                  {postHeadline(post.title)}
                </span>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:hidden">
                  <BlogStatusChip status={post.status} />
                  <span>{postDate(post)}</span>
                  {post.isFeatured ? <span>Featured</span> : null}
                </div>
              </div>
              {post.isFeatured ? (
                <Badge tone="neutral" className="shrink-0 max-sm:hidden">
                  Featured
                </Badge>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor("status", {
        header: "Status",
        meta: FROM_SM,
        cell: (info) => <BlogStatusChip status={info.getValue()} />,
      }),
      columnHelper.accessor("category", {
        header: "Category",
        meta: FROM_MD,
        cell: (info) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {BLOG_CATEGORY_LABELS[info.getValue()]}
          </span>
        ),
      }),
      columnHelper.accessor("author", {
        header: "Author",
        meta: FROM_MD,
        cell: (info) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {info.getValue() || "—"}
          </span>
        ),
      }),
      columnHelper.accessor("publishedAt", {
        header: "Date",
        meta: FROM_SM,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {postDate(row.original)}
          </span>
        ),
      }),
      columnHelper.accessor("viewCount", {
        header: "Views",
        meta: {
          headerClassName: `${FROM_MD.headerClassName} text-right`,
          cellClassName: `${FROM_MD.cellClassName} text-right`,
        },
        cell: (info) => (
          <span className="text-sm tabular-nums text-muted-foreground">{info.getValue() ?? 0}</span>
        ),
      }),
    ],
    []
  );

  return (
    // A phone's one column needs no header: it stays for screen readers.
    <div className="contents max-sm:[&_thead]:sr-only">
      <AdminDataTable
        data={posts}
        columns={columns}
        columnVisibility={columnVisibility}
        onRowClick={(post) => router.push(`${BLOG_PATH}/${post.id}/edit`)}
        emptyTitle="No posts match"
        emptyDescription="Try a different search or filter."
      />
    </div>
  );
}
