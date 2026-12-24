import { useState } from "react";
import { useRouter } from "next/navigation";
import { markSocialPost } from "@/features/marketing/social-posts.actions";
import { useToast } from "@/shared/lib/hooks/use-toast";

/** Marks a post as published, or takes the mark back. True once it's saved: its status shows it. */
export function useMarkPost(): {
  marking: boolean;
  mark: (postId: string, published: boolean) => Promise<boolean>;
} {
  const router = useRouter();
  const { toast } = useToast();
  const [marking, setMarking] = useState(false);

  async function mark(postId: string, published: boolean) {
    setMarking(true);
    const result = await markSocialPost({ postId, published }).catch(() => null);
    setMarking(false);
    // Refused too: someone else may have deleted it.
    router.refresh();
    if (!result?.success) {
      toast({
        title: "Post not updated",
        description: result?.error ?? "Couldn't reach the server. Try again.",
        variant: "destructive",
      });
      return false;
    }
    return true;
  }

  return { marking, mark };
}
