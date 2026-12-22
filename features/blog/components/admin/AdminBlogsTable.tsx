"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { createColumnHelper } from "@tanstack/react-table";
import { FileText, Star } from "lucide-react";
import type { BlogListItem } from "@/features/blog/blog.types";
import { BLOG_CATEGORY_LABELS } from "@/features/blog/blog.constants";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { postDay, postHeadline } from "./blog-words";
import { BlogStatusChip } from "./BlogStatusChip";

const columnHelper = createColumnHelper<BlogListItem>();

/** Columns a phone leaves out, so the post, its status and date fit. */
const PHONE_HIDDEN = {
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
            <div className="flex max-w-[12rem] items-center gap-3 sm:max-w-[26rem] xl:max-w-[36rem]">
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
              <span className="min-w-0 truncate text-sm font-medium text-foreground">
                {postHeadline(post.title)}
              </span>
              {post.isFeatured && (
                <Star
                  className="h-3.5 w-3.5 shrink-0 fill-current text-warning"
                  aria-label="Featured"
                />
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor("status", {
        header: "Status",
        // The last column on a phone (Date is hidden), so it takes the table's end padding there.
        meta: { headerClassName: "pr-5 sm:pr-2", cellClassName: "pr-5 sm:pr-2" },
        cell: (info) => <BlogStatusChip status={info.getValue()} />,
      }),
      columnHelper.accessor("category", {
        header: "Category",
        meta: PHONE_HIDDEN,
        cell: (info) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {BLOG_CATEGORY_LABELS[info.getValue()]}
          </span>
        ),
      }),
      columnHelper.accessor("author", {
        header: "Author",
        meta: PHONE_HIDDEN,
        cell: (info) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {info.getValue() || "—"}
          </span>
        ),
      }),
      columnHelper.accessor("publishedAt", {
        header: "Date",
        meta: { headerClassName: "hidden sm:table-cell", cellClassName: "hidden sm:table-cell" },
        cell: ({ row }) => {
          const post = row.original;
          const date =
            post.status === "PUBLISHED" && post.publishedAt ? post.publishedAt : post.createdAt;
          return (
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {date ? postDay(date) : "—"}
            </span>
          );
        },
      }),
      columnHelper.accessor("viewCount", {
        header: "Views",
        meta: PHONE_HIDDEN,
        cell: (info) => (
          <span className="text-sm tabular-nums text-muted-foreground">{info.getValue() ?? 0}</span>
        ),
      }),
    ],
    []
  );

  return (
    <AdminDataTable
      data={posts}
      columns={columns}
      columnVisibility={columnVisibility}
      onRowClick={(post) => router.push(`/admin/marketing/blog/${post.id}/edit`)}
      emptyTitle="No posts match"
      emptyDescription="Try a different search or view, or write a new post."
    />
  );
}
