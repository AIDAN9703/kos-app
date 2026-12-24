"use client";

import { useRef, useState } from "react";
import type { Idea } from "@/features/marketing/studio.types";
import { CHANGES_MAX } from "@/features/marketing/studio.validation";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import { toast } from "@/shared/lib/hooks/use-toast";
import { focusField } from "../focus-field";
import { askStudio } from "./ask-studio";
import { focusIdea, showIdea } from "./focus-idea";
import { sayNotDone } from "./studio-toasts";

const CHANGES_ID = "idea-changes";

/**
 * What to change in one idea, which is then written again. That can take a minute, so it can be
 * closed meanwhile: the idea still changes, and a toast says so.
 */
export function ReviseDialog({
  idea,
  onRevised,
  onClose,
}: {
  idea: Idea;
  onRevised: (idea: Idea) => void;
  onClose: () => void;
}) {
  const [changes, setChanges] = useState("");
  const [revising, setRevising] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A used idea comes back as a new one. */
  const focusOn = useRef(idea.id);
  const closed = useRef(false);

  function close() {
    closed.current = true;
    onClose();
  }

  function refuse(why: string) {
    setError(why);
    focusField(CHANGES_ID);
  }

  async function revise() {
    if (!changes.trim()) return refuse("Enter the changes.");
    setRevising(true);
    setError(null);
    const answer = await askStudio({ revise: { ideaId: idea.id, changes } });
    if (!answer.ok) {
      const why = answer.fieldErrors?.changes?.[0] ?? answer.message;
      if (closed.current) return sayNotDone("Idea not revised", why);
      setRevising(false);
      return refuse(why);
    }
    focusOn.current = answer.idea.id;
    onRevised(answer.idea);
    // Closed already, onClose would close whatever has been opened on the card since.
    if (closed.current) toast({ title: "Idea revised" });
    else onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          // A new idea goes first in Saved, which may be off the screen.
          if (focusOn.current === idea.id) focusIdea(idea.id);
          else showIdea(focusOn.current);
        }}
      >
        <DialogHeader>
          <DialogTitle>Revise idea</DialogTitle>
          <DialogDescription className="line-clamp-2 wrap-anywhere">
            {idea.content.title}
          </DialogDescription>
        </DialogHeader>
        <Field label="Changes" htmlFor={CHANGES_ID} error={error}>
          <Textarea
            id={CHANGES_ID}
            rows={3}
            value={changes}
            maxLength={CHANGES_MAX}
            readOnly={revising}
            placeholder="Shorter, with the sandbar as the location"
            aria-invalid={error !== null}
            aria-describedby={`${CHANGES_ID}-message`}
            onChange={(e) => {
              setChanges(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="glass" size="pill" onClick={close}>
            {revising ? "Close" : "Cancel"}
          </Button>
          <Button type="button" size="pill" disabled={revising} onClick={() => void revise()}>
            {revising ? "Revising…" : "Revise idea"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
