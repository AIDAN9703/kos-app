"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, UserX } from "lucide-react";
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
import { unsubscribePersonAction } from "../people.actions";
import type { UnsubscribeFrom } from "../people.validation";

/** Each row's name, what the title and toast add to "Unsubscribe Robin", and what it stops. */
const FROM: Record<UnsubscribeFrom, { row: string; what: string; stops: string }> = {
  MARKETING_EMAIL: {
    row: "Marketing email",
    what: "",
    stops:
      "They stop getting offers and news by email. Emails about their trips still come. You can't undo this: only they can sign up again.",
  },
  SMS_MARKETING: {
    row: "Marketing SMS",
    what: " from marketing SMS",
    stops:
      "They stop getting offers and news by text. Texts about their trips aren't affected. You can't undo this: only they can sign up again.",
  },
};

/**
 * The Marketing email or Marketing SMS row's ⋯ on a person's page: Unsubscribe,
 * in red, after a confirm, since the team can't undo it. `who` is their name,
 * or their email when they have none.
 */
export function UnsubscribeMenu({
  customerId,
  who,
  from,
}: {
  customerId: string;
  who: string;
  from: UnsubscribeFrom;
}) {
  const { row, what, stops } = FROM[from];
  const router = useRouter();
  const { toast } = useToast();
  const [asking, setAsking] = useState(false);
  const [pending, startTransition] = useTransition();

  const unsubscribe = () =>
    startTransition(async () => {
      const result = await unsubscribePersonAction(customerId, from).catch(() => null);
      if (!result?.success) {
        toast({
          title: "That didn't work",
          description: result?.error ?? "Couldn't reach the server. Try again.",
          variant: "destructive",
        });
        return;
      }
      toast({ title: `${who} is unsubscribed${what}` });
      setAsking(false);
      router.refresh();
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="glass" size="icon-round" aria-label={`${row} actions`}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setAsking(true)} className="text-destructive">
            <UserX className="size-4" />
            Unsubscribe
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={asking} onOpenChange={(open) => !open && !pending && setAsking(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="break-words">
              Unsubscribe {who}
              {what}?
            </DialogTitle>
            <DialogDescription>{stops}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="glass" size="pill" onClick={() => setAsking(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="destructive" size="pill" onClick={unsubscribe} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              Unsubscribe
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
