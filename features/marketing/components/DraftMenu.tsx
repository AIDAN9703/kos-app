"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { deleteCampaignDraft } from "@/features/marketing/marketing.actions";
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

/** A draft's ⋯: Delete draft, which asks first. `onDeleted` stops it saving on the way out. */
export function DraftMenu({
  campaignId,
  label,
  onDeleted,
}: {
  campaignId: string;
  label: string;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    const result = await deleteCampaignDraft(campaignId).catch(() => null);
    if (result?.success) {
      onDeleted();
      router.replace("/admin/marketing/campaigns");
      return;
    }
    setDeleting(false);
    setAsking(false);
    toast({
      title: "Not deleted",
      description: result?.error ?? "Couldn't reach the server. Try again.",
      variant: "destructive",
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="glass" size="icon-round" aria-label="More for this draft">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onSelect={() => setAsking(true)}
          >
            <Trash2 className="size-4" />
            Delete draft
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={asking} onOpenChange={(o) => !deleting && setAsking(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="leading-snug wrap-anywhere">Delete “{label}”?</DialogTitle>
            <DialogDescription>
              The draft is removed for good. Nothing has been sent.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              onClick={() => setAsking(false)}
              disabled={deleting}
            >
              Keep it
            </Button>
            <Button
              variant="destructive"
              size="pill"
              onClick={() => void remove()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete draft"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
