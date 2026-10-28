import { Button } from "@/shared/components/ui/button";
import { openAsOwnerAction } from "../owner.actions";

/**
 * The owner face's glass Open as owner (PORTALS 9.7): the owner's portal as
 * its Owner sees it, read-only. Admins only (the door checks).
 */
export function OpenAsOwnerButton({ accountId }: { accountId: string }) {
  return (
    <form action={openAsOwnerAction.bind(null, accountId)} className="shrink-0">
      <Button type="submit" variant="glass" className="h-10 rounded-full px-5">
        Open as owner
      </Button>
    </form>
  );
}
