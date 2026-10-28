"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EyeOff, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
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
import { useToast } from "@/shared/lib/hooks/use-toast";

/** The boat page's ⋯ (PORTALS 9.8): Hide a live boat from the site, or delete it after a confirm. */
export function BoatMenu({ boatId, name, live }: { boatId: string; name: string; live: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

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

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="glass"
            className="size-11 shrink-0 rounded-full border-0 p-0"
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
        <DropdownMenuContent align="end" className="w-48">
          {live ? (
            <DropdownMenuItem onSelect={hide}>
              <EyeOff className="mr-2 size-4" />
              Hide from the site
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() => setConfirming(true)}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="mr-2 size-4" />
            Delete boat
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl">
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
