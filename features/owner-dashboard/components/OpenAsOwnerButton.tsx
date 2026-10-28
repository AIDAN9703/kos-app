import { Button } from "@/shared/components/ui/button";
import { openAsOwnerAction } from "../owner.actions";

/**
 * The owner face's glass Open as owner (PORTALS 9.7): the owner's portal as
 * its Owner sees it, read-only. Admins only (the door checks).
 */
export function OpenAsOwnerButton({ accountId }: { accountId: string }) {
  return (
    <form action={openAsOwnerAction.bind(null, accountId)} className="shrink-0">
      {/* h-11: the header's height, level with the ⋯ beside it. */}
      <Button type="submit" variant="glass" size="pill" className="h-11">
        Open as owner
      </Button>
    </form>
  );
}
