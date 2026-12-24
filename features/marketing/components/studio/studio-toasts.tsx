import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import { toast } from "@/shared/lib/hooks/use-toast";
import { plural } from "@/shared/lib/utils/plural";
import { CALENDAR_PATH } from "../suite/suite-words";

/** Undo needs longer than a toast's five seconds. */
const UNDO_MS = 12_000;

/** What didn't happen and why: an action's refusal, or no answer at all. */
export function sayNotDone(title: string, error: string | undefined): void {
  toast({
    title,
    description: error ?? "Couldn't reach the server. Try again.",
    variant: "destructive",
  });
}

/** Ideas became planned posts: the way to them, and Undo. */
export function sayPlanned(count: number, month: string, onUndo: () => void): void {
  let undone = false;
  function undo() {
    // It can still be pressed while it closes, and a second Undo would find the posts gone.
    if (undone) return;
    undone = true;
    dismiss();
    onUndo();
  }
  const { dismiss } = toast({
    title: `${plural(count, "post")} added to the calendar`,
    description: (
      <span className="mt-1 flex gap-4">
        <Button asChild variant="link" className="text-meta">
          <Link href={calendarMonth(month)}>View calendar</Link>
        </Button>
        <Button type="button" variant="link" className="text-meta" onClick={undo}>
          Undo
        </Button>
      </span>
    ),
    duration: UNDO_MS,
  });
}

export const calendarMonth = (month: string): string => `${CALENDAR_PATH}?month=${month}`;
