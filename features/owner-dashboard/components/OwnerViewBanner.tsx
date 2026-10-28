import { Button } from "@/shared/components/ui/button";
import { exitOwnerViewAction } from "../owner.actions";

/**
 * "Open as owner" (PORTALS 9.7): above the portal while an admin looks at an
 * owner's portal as its Owner sees it. Read-only: the server refuses every
 * write. Back to admin ends the view and returns to the owner face.
 */
export function OwnerViewBanner({ accountName }: { accountName: string }) {
  return (
    <div className="shrink-0 px-4 pt-3 md:px-6 xl:px-12">
      <div
        role="status"
        className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-glass-strong px-4 py-2.5 ring-1 ring-inset ring-glass-border"
      >
        <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-warning-soft px-2.5 text-xs font-semibold text-warning ring-1 ring-inset ring-warning/40">
          Read-only
        </span>
        <p className="min-w-0 flex-1 truncate text-sm text-foreground">
          <span className="font-semibold">{accountName}</span>
          <span className="text-muted-foreground"> as its owner sees it</span>
        </p>
        <form action={exitOwnerViewAction}>
          <Button type="submit" variant="glass" size="sm" className="rounded-full px-4">
            Back to admin
          </Button>
        </form>
      </div>
    </div>
  );
}
