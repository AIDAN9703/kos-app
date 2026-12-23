"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, Trash2, UserCheck, UserX } from "lucide-react";
import {
  deleteBrokerRecordAction,
  setBrokerRecordActiveAction,
} from "@/features/commissions/brokers.actions";
import { deleteGuestAction } from "@/features/customers/customers.actions";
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";

type RecordActionsMenuProps =
  | {
      /** A guest record with no login. */
      kind: "guest";
      id: string;
      name: string;
      canDelete: boolean;
      /** Why Delete isn't offered, when someone can lift it (PersonPageVM can.deleteBlockedBy). */
      deleteBlockedBy: string | null;
    }
  | {
      /** A broker record with no login. */
      kind: "broker";
      id: string;
      name: string;
      deactivated: boolean;
      /** Deactivate and Reactivate (a super admin's). */
      canDeactivate: boolean;
      canDelete: boolean;
    };

type Confirming = "deactivate" | "delete" | null;

/** The confirm's words, by what's being done to which record. */
const CONFIRM_WORDS = {
  guestDelete:
    "Their record is removed for good, from the mailing list too. If they only asked for no more emails, unsubscribe them instead: someone deleted can be added again.",
  brokerDelete:
    "Their broker record is removed for good. They have no clients or commissions, so nothing else changes.",
  brokerDeactivate:
    "They're marked deactivated. Anything they're owed stays on Commissions, and you can reactivate them any time.",
};

/**
 * The person page's ⋯ for someone with no login (the login's own is
 * UserActionsMenu), as the owner face's: a guest record's Delete guest; a
 * broker record's Reactivate, or Deactivate, then Delete broker. Reactivate
 * runs straight away; the red items come after it, behind a separator, each
 * with a confirm. Delete shows only when nothing keeps the record
 * (PersonPageVM can.delete); a guest kept by something someone can lift says
 * so in its place. Nothing when none of them is this viewer's.
 */
export function RecordActionsMenu(props: RecordActionsMenuProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [pending, startTransition] = useTransition();

  const canDeactivate = props.kind === "broker" && props.canDeactivate;
  const reactivate = props.kind === "broker" && canDeactivate && props.deactivated;
  const deactivate = props.kind === "broker" && canDeactivate && !props.deactivated;
  const blockedBy = props.kind === "guest" && !props.canDelete ? props.deleteBlockedBy : null;
  if (!props.canDelete && !canDeactivate && !blockedBy) return null;

  function run(work: () => Promise<ActionResponse<null>>, after?: () => void) {
    startTransition(async () => {
      const result = await work();
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: result.message ?? "Done" });
      setConfirming(null);
      after?.();
    });
  }

  const remove = () =>
    run(
      () =>
        props.kind === "guest" ? deleteGuestAction(props.id) : deleteBrokerRecordAction(props.id),
      () => router.replace("/admin/directory")
    );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* size-11: level with the header's other buttons. */}
          <Button
            variant="glass"
            size="icon-round"
            className="size-11"
            aria-label={props.kind === "guest" ? "Guest actions" : "Broker actions"}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {reactivate ? (
            <DropdownMenuItem
              onSelect={() => run(() => setBrokerRecordActiveAction(props.id, true))}
              disabled={pending}
            >
              <UserCheck className="size-4" />
              Reactivate
            </DropdownMenuItem>
          ) : null}
          {reactivate && props.canDelete ? <DropdownMenuSeparator /> : null}
          {deactivate ? (
            <DropdownMenuItem
              onSelect={() => setConfirming("deactivate")}
              className="text-destructive"
            >
              <UserX className="size-4" />
              Deactivate
            </DropdownMenuItem>
          ) : null}
          {props.canDelete ? (
            <DropdownMenuItem onSelect={() => setConfirming("delete")} className="text-destructive">
              <Trash2 className="size-4" />
              {props.kind === "guest" ? "Delete guest" : "Delete broker"}
            </DropdownMenuItem>
          ) : null}
          {blockedBy ? (
            <DropdownMenuLabel className="px-2.5 py-2 text-[13px] leading-5 font-normal text-muted-foreground">
              {blockedBy}
            </DropdownMenuLabel>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => !open && !pending && setConfirming(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirming === "deactivate" ? `Deactivate ${props.name}?` : `Delete ${props.name}?`}
            </DialogTitle>
            <DialogDescription>
              {confirming === "deactivate"
                ? CONFIRM_WORDS.brokerDeactivate
                : props.kind === "guest"
                  ? CONFIRM_WORDS.guestDelete
                  : CONFIRM_WORDS.brokerDelete}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              onClick={() => setConfirming(null)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="pill"
              disabled={pending}
              onClick={() =>
                confirming === "deactivate"
                  ? run(() => setBrokerRecordActiveAction(props.id, false))
                  : remove()
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : null}
              {confirming === "deactivate" ? "Deactivate" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
