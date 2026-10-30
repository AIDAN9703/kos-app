import { Button } from "@/shared/components/ui/button";
import { exitOwnerViewAction } from "../owner.actions";
import { ToneChip } from "./ToneChip";

/**
 * "Open as owner" (PORTALS 9.7): above the portal while an admin looks at an
 * owner's portal as its Owner sees it. Read-only: the server refuses every
 * write. Back to admin ends the view and returns to the owner face. Its row
 * is the owner frame (the website's 1200px), so it lines up with the bar
 * and the page; one line on a phone too, the name cut short before the
 * button wraps.
 */
export function OwnerViewBanner({ accountName }: { accountName: string }) {
  return (
    <div className="shrink-0 pt-3">
      <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-8">
        <div
          role="status"
          className="flex items-center gap-3 rounded-2xl bg-glass-strong py-2 pr-2 pl-3 ring-1 ring-glass-border ring-inset"
        >
          <ToneChip tone="warning">Read-only</ToneChip>
          <p className="min-w-0 flex-1 truncate text-sm text-foreground">
            <span className="font-semibold">{accountName}</span>
            <span className="text-muted-foreground"> as its owner sees it</span>
          </p>
          <form action={exitOwnerViewAction} className="shrink-0">
            <Button type="submit" variant="glass" size="pill-sm">
              Back to admin
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
