"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import { captionSchema, type CaptionInput } from "@/features/marketing/studio.validation";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { askStudio } from "./ask-studio";
import { sayNotDone } from "./studio-toasts";

/** A caption, and what to check in it before it's used. */
interface Written {
  caption: string;
  warnings: string[];
}

/**
 * Generate, beside a post's caption: writes one from what the form has so far. Words already in the
 * field are only replaced once someone has seen the new ones and says so.
 */
export function GenerateCaption({
  input,
  hasCaption,
  onCaption,
  onRefused,
  onWriting,
}: {
  input: CaptionInput;
  hasCaption: boolean;
  onCaption: (caption: string, warnings: string[]) => void;
  /** What the form still needs for one, by field. */
  onRefused: (fieldErrors: Partial<Record<keyof CaptionInput, string[]>>) => void;
  /** While it's written there's no caption to save yet, so its form waits. */
  onWriting: (writing: boolean) => void;
}) {
  const [writing, setWriting] = useState(false);
  const [offered, setOffered] = useState<Written | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Read once the answer is there: someone may have started typing meanwhile.
  const written = useRef(hasCaption);
  useEffect(() => {
    written.current = hasCaption;
  }, [hasCaption]);

  function busy(is: boolean) {
    setWriting(is);
    onWriting(is);
  }

  async function generate() {
    const checked = captionSchema.safeParse(input);
    if (!checked.success) return onRefused(z.flattenError(checked.error).fieldErrors);
    busy(true);
    const answer = await askStudio({ caption: input });
    flushSync(() => busy(false));
    // Locked while it was writing, the button let go of the keyboard.
    if (document.activeElement === document.body) button.current?.focus();
    if (!answer.ok) {
      if (answer.fieldErrors) return onRefused(answer.fieldErrors);
      return sayNotDone("Caption not generated", answer.message);
    }
    if (written.current) setOffered(answer);
    else onCaption(answer.caption, answer.warnings);
  }

  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="link"
        className="text-meta"
        disabled={writing}
        onClick={() => void generate()}
      >
        <span aria-live="polite">{writing ? "Generating…" : "Generate"}</span>
        <span className="sr-only"> caption</span>
      </Button>
      <Dialog open={offered !== null} onOpenChange={(open) => !open && setOffered(null)}>
        <DialogContent
          className="sm:max-w-md"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            button.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Replace caption?</DialogTitle>
            <DialogDescription>The current caption will be replaced.</DialogDescription>
          </DialogHeader>
          <p className="max-h-72 overflow-y-auto rounded-card bg-muted px-4 py-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-line">
            {offered?.caption}
          </p>
          <DialogFooter>
            <Button type="button" variant="glass" size="pill" onClick={() => setOffered(null)}>
              Keep current
            </Button>
            <Button
              type="button"
              size="pill"
              onClick={() => {
                if (offered) onCaption(offered.caption, offered.warnings);
                setOffered(null);
              }}
            >
              Replace caption
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
