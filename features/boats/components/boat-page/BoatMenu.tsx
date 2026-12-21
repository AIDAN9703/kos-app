"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, EyeOff, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { deleteBoat } from "@/features/boats/boat.actions";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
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
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { useToast } from "@/shared/lib/hooks/use-toast";

/**
 * The boat page's ⋯ (PORTALS 9.8): Hide a live boat from the site, or delete
 * it after a confirm (only for a role that deletes boats, boat:delete:
 * Operations edits boats but doesn't delete them). On a phone it also holds
 * Public page, which the header shows beside it from sm up. With nothing in
 * it, there is no ⋯.
 */
export function BoatMenu({
  boatId,
  name,
  live,
  publicHref,
}: {
  boatId: string;
  name: string;
  live: boolean;
  /** The boat's page on the site, while it's live. */
  publicHref: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const canDelete = useAdminCan()({ boat: ["delete"] });

  function remove() {
    startTransition(async () => {
      const result = await deleteBoat(boatId);
      if (result.success) {
        toast({ title: `${name} deleted` });
        router.push("/admin/boats");
      } else {
        toast({
          title: "Couldn't delete the boat",
          description: result.error,
          variant: "destructive",
        });
        setConfirming(false);
      }
    });
  }

  function hide() {
    startTransition(async () => {
      const result = await saveBoatBookingSettingsAction({ boatId, patch: { active: false } });
      if (result.success) {
        toast({
          title: `${name} is hidden`,
          description: "Guests can't find or book it until it's put live again.",
        });
        router.refresh();
      } else {
        toast({
          title: "Couldn't hide the boat",
          description: result.error,
          variant: "destructive",
        });
      }
    });
  }

  if (!publicHref && !live && !canDelete) return null;

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          {/* size-11: as tall as the header's pill buttons beside it. */}
          <Button
            variant="glass"
            size="icon-round"
            className="size-11"
            aria-label="More: hide or delete"
            disabled={pending}
          >
            {pending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <MoreHorizontal className="size-4" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {publicHref ? (
            <DropdownMenuItem asChild className="sm:hidden">
              <a href={publicHref} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-2 size-4" />
                Public page
              </a>
            </DropdownMenuItem>
          ) : null}
          {live ? (
            <DropdownMenuItem onSelect={hide}>
              <EyeOff className="mr-2 size-4" />
              Hide from the site
            </DropdownMenuItem>
          ) : null}
          {canDelete ? (
            <DropdownMenuItem
              onSelect={() => setConfirming(true)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 size-4" />
              Delete boat
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {name}?</DialogTitle>
            <DialogDescription>
              The boat comes off the site and out of admin. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="glass"
              size="pill"
              onClick={() => setConfirming(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button variant="destructive" size="pill" onClick={remove} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
