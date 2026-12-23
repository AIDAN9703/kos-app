import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";

/**
 * A post's own skeleton (New post, a post's page), so the Blog list's
 * skeleton doesn't flash while it loads: the words on the left, publishing,
 * image and search engines on the right, and the bar with Save at the bottom,
 * as BlogForm.
 */
export function BlogPostLoading() {
  return (
    <GlassPage>
      <div className="mb-5 flex items-center gap-4">
        <div className="size-10 animate-pulse rounded-full bg-glass-strong" />
        <div className="h-7 w-48 flex-1 animate-pulse rounded-full bg-glass-strong sm:flex-none" />
      </div>
      <GlassColumns
        side={
          <>
            <div className="glass-panel h-72 animate-pulse" />
            <div className="glass-panel h-40 animate-pulse" />
            <div className="glass-panel h-56 animate-pulse" />
          </>
        }
      >
        <div className="glass-panel h-[32rem] animate-pulse" />
      </GlassColumns>
      <div className="glass-panel sticky bottom-0 mt-5 h-16 animate-pulse" />
    </GlassPage>
  );
}
