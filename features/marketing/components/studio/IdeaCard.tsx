"use client";

import { useState, type ReactNode } from "react";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { Idea } from "@/features/marketing/studio.types";
import { deleteIdea, saveIdea } from "@/features/marketing/studio.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { DeleteIdeaDialog } from "./DeleteIdeaDialog";
import { ideaTitleId } from "./focus-idea";
import { ReviseDialog } from "./ReviseDialog";
import { sayNotDone } from "./studio-toasts";

/** What a card tells the page, and what it knows of it. */
export interface IdeaCardEvents {
  /** It's in Saved and not in the viewer's Recent: taken off Saved, it's gone. */
  onlySaved: boolean;
  onChange: (change: Partial<Idea>) => void;
  onRevised: (idea: Idea) => void;
  onRemoved: () => void;
}

/**
 * An idea: its title, when and where it goes, what to check, then its words. Under them the one
 * thing to do with it, Save, and Revise and Delete in the menu.
 */
export function IdeaCard({
  idea,
  facts,
  photo,
  used,
  action,
  children,
  onlySaved,
  onChange,
  onRevised,
  onRemoved,
}: IdeaCardEvents & {
  idea: Idea;
  /** "Reel · Instagram · Thu, Jan 7, 6:00 PM ET" */
  facts: string;
  photo?: ReactNode;
  /** What was made from it: "Added". */
  used: string | null;
  /** Its main button. */
  action: ReactNode;
  children: ReactNode;
}) {
  const { title, offerCode } = idea.content;
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<"revise" | "unsave" | "delete" | null>(null);
  const titleId = ideaTitleId(idea.id);
  const saved = idea.savedAt !== null;

  /** Saves it, or takes it off Saved. False when that didn't happen. */
  async function save(): Promise<boolean> {
    setSaving(true);
    const result = await saveIdea(idea.id, !saved).catch(() => null);
    setSaving(false);
    if (!result?.success) {
      sayNotDone(saved ? "Idea still saved" : "Idea not saved", result?.error);
      return false;
    }
    onChange({ savedAt: saved ? null : new Date() });
    return true;
  }

  async function remove(): Promise<boolean> {
    const result = await deleteIdea(idea.id).catch(() => null);
    if (!result?.success) {
      sayNotDone("Idea not deleted", result?.error);
      return false;
    }
    onRemoved();
    return true;
  }

  return (
    <GlassPanel>
      <article aria-labelledby={titleId} className="@container flex scroll-mt-5 flex-col gap-4">
        <div className="flex flex-col gap-4 @md:flex-row @md:gap-5">
          {photo}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <header>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <h3
                  id={titleId}
                  tabIndex={-1}
                  className="min-w-0 rounded-sm text-[15px] font-semibold tracking-tight wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {title}
                </h3>
                {used ? <Badge tone="success">{used}</Badge> : null}
                {offerCode ? <Badge tone="offer">{offerCode}</Badge> : null}
              </div>
              {facts ? (
                <p className="mt-1 text-[13px] text-pretty text-muted-foreground tabular-nums">
                  {facts}
                </p>
              ) : null}
              {idea.warnings.length > 0 ? (
                <p className="mt-1 text-[13px] font-medium text-pretty text-warning">
                  {idea.warnings.join(" ")}
                </p>
              ) : null}
            </header>
            {children}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {action}
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            aria-pressed={saved}
            disabled={saving}
            onClick={() => (saved && onlySaved ? setAsking("unsave") : void save())}
          >
            {saved ? "Saved" : "Save"}
            <span className="sr-only">: {title}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="glass"
                size="icon-round"
                aria-label={`More actions: ${title}`}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              // The dialog it opened has the keyboard.
              onCloseAutoFocus={(e) => asking && e.preventDefault()}
            >
              <DropdownMenuItem onSelect={() => setAsking("revise")}>
                <Pencil className="size-4" />
                Revise
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => setAsking("delete")}
              >
                <Trash2 className="size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </article>
      {asking === "revise" ? (
        <ReviseDialog idea={idea} onRevised={onRevised} onClose={() => setAsking(null)} />
      ) : null}
      {asking === "unsave" ? (
        <DeleteIdeaDialog
          idea={idea}
          title="Remove from Saved?"
          sentence="This idea will be removed for the whole team."
          button="Remove"
          deletingButton="Removing…"
          onDelete={save}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {asking === "delete" ? (
        <DeleteIdeaDialog
          idea={idea}
          title={`Delete “${title}”?`}
          sentence="This idea will be permanently deleted."
          button="Delete idea"
          deletingButton="Deleting…"
          onDelete={remove}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </GlassPanel>
  );
}
