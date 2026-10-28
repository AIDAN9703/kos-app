import { Button } from "@/shared/components/ui/button";
import { exitOwnerViewAction } from "../owner.actions";
import { ToneChip } from "./ToneChip";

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
        <ToneChip tone="warning">Read-only</ToneChip>
        {/* On a phone the name gets its own line under the chip and the button, so it isn't cut short. */}
        <p className="order-last min-w-0 basis-full truncate text-sm text-foreground sm:order-none sm:flex-1 sm:basis-auto">
          <span className="font-semibold">{accountName}</span>
          <span className="text-muted-foreground"> as its owner sees it</span>
        </p>
        <form action={exitOwnerViewAction} className="ml-auto sm:ml-0">
          <Button type="submit" variant="glass" size="pill-sm">
            Back to admin
          </Button>
        </form>
      </div>
    </div>
  );
}
