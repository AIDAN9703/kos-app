"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Trash2 } from "lucide-react";
import type { PostStatus } from "@/features/marketing/domain/social-posts";
import type { SocialPost } from "@/features/marketing/marketing.types";
import { deleteSocialPost } from "@/features/marketing/social-posts.actions";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { PostStatusBadge } from "./post-status";
import { useMarkPost } from "./use-mark-post";

/** Over a post's fields: its status, marking it published or not, and Delete post, which asks first. */
export function PostActions({
  post,
  status,
  held,
  onMarked,
  onDeleted,
}: {
  post: SocialPost;
  status: PostStatus;
  /** Buffer has it: deleting it here would leave it there, and marking it published wouldn't stop it. */
  held: boolean;
  onMarked: (published: boolean) => void;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { marking, mark } = useMarkPost();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    const result = await deleteSocialPost(post.id).catch(() => null);
    setDeleting(false);
    // Refused too: someone else may have deleted it.
    router.refresh();
    if (!result?.success) {
      setAsking(false);
      toast({
        title: "Post not deleted",
        description: result?.error ?? "Couldn't reach the server. Try again.",
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Post deleted" });
    onDeleted();
  }

  const published = status === "PUBLISHED";
  return (
    <div className="flex items-center justify-between gap-3">
      <PostStatusBadge status={status} />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="glass"
          size="pill-sm"
          disabled={marking || (held && !published)}
          onClick={async () => {
            if (await mark(post.id, !published)) onMarked(!published);
          }}
        >
          {published ? "Mark as not published" : "Mark as published"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="glass" size="icon-round" aria-label="More actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              disabled={held}
              onSelect={() => setAsking(true)}
            >
              <Trash2 className="size-4" />
              Delete post
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Dialog open={asking} onOpenChange={(open) => !deleting && setAsking(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="leading-snug wrap-anywhere">Delete “{post.title}”?</DialogTitle>
            <DialogDescription>This post will be permanently deleted.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="glass"
              size="pill"
              disabled={deleting}
              onClick={() => setAsking(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="pill"
              disabled={deleting}
              onClick={() => void remove()}
            >
              {deleting ? "Deleting…" : "Delete post"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
