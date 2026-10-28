import { GlassPage } from "@/shared/admin/components/glass";

/**
 * A post's own skeleton (New post, a post's page), so the Blog list's
 * skeleton doesn't flash while it loads: the title, then the words on the
 * left and publishing, image and search engines on the right, as BlogForm.
 */
export function BlogPostLoading() {
  return (
    <GlassPage>
      <div className="mb-4 flex items-center gap-4">
        <div className="size-10 animate-pulse rounded-full bg-glass-strong" />
        <div className="h-7 w-48 animate-pulse rounded-full bg-glass-strong" />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="glass-panel h-[32rem] animate-pulse" />
        <div className="flex flex-col gap-4">
          <div className="glass-panel h-72 animate-pulse" />
          <div className="glass-panel h-56 animate-pulse" />
        </div>
      </div>
    </GlassPage>
  );
}
