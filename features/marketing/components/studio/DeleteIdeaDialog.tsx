"use client";

import { useState } from "react";
import type { Idea } from "@/features/marketing/studio.types";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { focusIdea } from "./focus-idea";

/**
 * Asks before an idea is gone for good: deleted, or taken off Saved with nowhere else to be. What
 * was made from it stays.
 */
export function DeleteIdeaDialog({
  idea,
  title,
  sentence,
  button,
  deletingButton,
  onDelete,
  onClose,
}: {
  idea: Idea;
  title: string;
  sentence: string;
  button: string;
  /** The button once it's pressed: "Deleting…" */
  deletingButton: string;
  /** False when it wasn't deleted. */
  onDelete: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const stays = idea.post
    ? " Its post stays on the calendar."
    : idea.campaignId
      ? " Its campaign stays."
      : "";
  return (
    <Dialog open onOpenChange={(open) => !open && !deleting && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusIdea(idea.id);
        }}
      >
        <DialogHeader>
          <DialogTitle className="leading-snug wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>{`${sentence}${stays}`}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="glass" size="pill" disabled={deleting} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="pill"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true);
              if (!(await onDelete())) onClose();
            }}
          >
            {deleting ? deletingButton : button}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
