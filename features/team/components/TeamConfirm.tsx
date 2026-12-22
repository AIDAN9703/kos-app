"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";

/** What a confirm says: Withdraw an invite, or Deactivate someone. */
export interface TeamConfirmWords {
  title: string;
  description: string;
  /** The red button's word. */
  confirm: string;
}

/**
 * Workspace members' confirm before a red action (Withdraw invite, Deactivate): what
 * happens, Cancel, and the red button. The words are kept by the caller
 * while it closes, so they don't vanish as it fades out.
 */
export function TeamConfirm({
  open,
  words,
  pending,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  words: TeamConfirmWords | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !pending && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{words?.title}</DialogTitle>
          <DialogDescription>{words?.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="glass" size="pill" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" size="pill" onClick={onConfirm} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {words?.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
