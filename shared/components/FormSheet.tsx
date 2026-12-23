"use client";

import type { FormEvent, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/shared/components/ui/sheet";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A form in a side sheet, laid out the same everywhere (Add person, New
 * boat, Set owner, …): the title and a line under it at the top, the fields
 * scrolling in the middle, and Cancel plus the gold action pinned at the
 * bottom. A general error shows above the buttons, and so does a `notice`:
 * what pressing the button will do when that isn't plain from its label
 * (Invite's "already has a KOS account" question), kept beside the button
 * so it's never scrolled out of view. `hideSubmit`: nothing to do here (a
 * refusal), so only Close shows. `noValidate`: the form checks its own
 * fields and says what's wrong under them, so the browser's bubbles stay off.
 */
export function FormSheet({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  savingLabel,
  saving = false,
  submitDisabled = false,
  error,
  notice,
  hideSubmit = false,
  noValidate = false,
  onSubmit,
  size = "md",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** One short line under the title; screen readers only when left out. */
  description?: ReactNode;
  submitLabel: ReactNode;
  /** Shown on the button while saving; defaults to the submit label. */
  savingLabel?: ReactNode;
  saving?: boolean;
  submitDisabled?: boolean;
  error?: ReactNode;
  /** A neutral line or two above the buttons, read out when it appears. */
  notice?: ReactNode;
  /** Only Close: the sheet can't be acted on. */
  hideSubmit?: boolean;
  /** Turns the browser's own checks off, for a form that shows its errors under the fields. */
  noValidate?: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  size?: "md" | "lg";
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn(
          "flex w-full flex-col gap-0 p-0",
          size === "lg" ? "sm:max-w-xl" : "sm:max-w-md"
        )}
      >
        <SheetHeader className="space-y-1 border-b border-border px-6 pb-4 pt-5 pr-12 text-left">
          <SheetTitle className="text-lg font-semibold tracking-tight">{title}</SheetTitle>
          <SheetDescription className={description ? "text-sm text-muted-foreground" : "sr-only"}>
            {description ?? title}
          </SheetDescription>
        </SheetHeader>
        <form
          noValidate={noValidate}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(e);
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">{children}</div>
          <div className="space-y-3 border-t border-border px-6 py-4">
            {notice ? (
              <div role="status" className="text-sm leading-relaxed text-foreground">
                {notice}
              </div>
            ) : null}
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <div className="flex items-center gap-2">
              <div className="ml-auto flex items-center gap-2">
                <Button
                  type="button"
                  variant="glass"
                  size="pill"
                  onClick={() => onOpenChange(false)}
                  disabled={saving}
                >
                  {hideSubmit ? "Close" : "Cancel"}
                </Button>
                {hideSubmit ? null : (
                  <Button type="submit" size="pill" disabled={saving || submitDisabled}>
                    {saving ? <Loader2 className="animate-spin" /> : null}
                    {saving ? (savingLabel ?? submitLabel) : submitLabel}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
