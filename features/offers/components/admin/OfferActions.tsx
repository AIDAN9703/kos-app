"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { plural } from "@/shared/lib/utils/plural";
import type { OfferPage } from "../../offer.types";
import { deleteOffer, turnOffer } from "../../offers.actions";
import { CopyOfferLink } from "./CopyOfferLink";
import { activatedWords, offerGroup, OFFERS_PATH } from "./offer-words";

/** On a phone, a little less padding, so the row and its ⋯ fit on one line. */
const SNUG = "max-sm:px-4";

/**
 * One offer's buttons. The gold one is the next thing to do with it: copy its link while it's
 * active or scheduled, activate it when it was deactivated, else edit it (new dates, a higher
 * limit). Duplicate, Deactivate and Delete (only while no trip has it) are in the ⋯.
 */
export function OfferActions({
  offer,
  emailHref,
}: {
  offer: Pick<
    OfferPage,
    "id" | "code" | "status" | "startsAt" | "endsAt" | "maxUses" | "used" | "locked" | "canEdit"
  >;
  /** Starts a campaign with it; null when it can't go in an email, or they don't send any. */
  emailHref: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [asking, setAsking] = useState<"off" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const { id, code, status, canEdit } = offer;
  const works = offerGroup(status) !== "over";
  const off = status === "TURNED_OFF";
  const canDeactivate = !off && status !== "ENDED";

  async function run(action: Promise<ActionResponse<null>>, done: () => void) {
    setBusy(true);
    setFailure(null);
    const result = await action.catch(() => null);
    if (result?.success) return done();
    setBusy(false);
    setFailure(result?.error ?? "Couldn't reach the server. Try again.");
  }

  const turn = (on: boolean) =>
    run(turnOffer({ offerId: id, on }), () => {
      setBusy(false);
      setAsking(null);
      toast({ title: on ? activatedWords(offer, new Date()) : `${code} deactivated` });
    });

  function ask(what: "off" | "delete") {
    setFailure(null);
    setAsking(what);
  }

  return (
    <>
      {works ? <CopyOfferLink code={code} variant="default" className={SNUG} /> : null}
      {canEdit && off ? (
        <Button
          type="button"
          size="pill"
          className={SNUG}
          disabled={busy}
          onClick={() => void turn(true)}
        >
          {busy ? "Activating…" : "Activate"}
        </Button>
      ) : null}
      {emailHref ? (
        <Button asChild variant="glass" size="pill" className={SNUG}>
          <Link href={emailHref}>New campaign</Link>
        </Button>
      ) : null}
      {canEdit ? (
        <Button asChild variant={works || off ? "glass" : "default"} size="pill" className={SNUG}>
          <Link href={`${OFFERS_PATH}/${id}/edit`}>Edit</Link>
        </Button>
      ) : null}
      {canEdit ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="glass"
              size="icon-round"
              className="size-10"
              aria-label={`More actions for ${code}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem asChild>
              <Link href={`${OFFERS_PATH}/new?from=${id}`}>Duplicate</Link>
            </DropdownMenuItem>
            {canDeactivate || !offer.locked ? <DropdownMenuSeparator /> : null}
            {canDeactivate ? (
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => ask("off")}
              >
                Deactivate
              </DropdownMenuItem>
            ) : null}
            {!offer.locked ? (
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => ask("delete")}
              >
                Delete
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {failure && asking === null ? (
        <p role="alert" className="basis-full text-sm text-destructive">
          {failure}
        </p>
      ) : null}

      <Confirm
        open={asking === "off"}
        title={`Deactivate ${code}?`}
        line={
          offer.used > 0
            ? `The promo code can't be redeemed until the offer is activated again. ${plural(offer.used, "existing trip")} will keep the discount.`
            : "The promo code can't be redeemed until the offer is activated again."
        }
        failure={failure}
        onClose={() => setAsking(null)}
        action={
          <Button type="button" size="pill" disabled={busy} onClick={() => void turn(false)}>
            {busy ? "Deactivating…" : "Deactivate"}
          </Button>
        }
      />
      <Confirm
        open={asking === "delete"}
        title={`Delete ${code}?`}
        line="This can't be undone."
        failure={failure}
        onClose={() => setAsking(null)}
        action={
          <Button
            type="button"
            variant="destructive"
            size="pill"
            disabled={busy}
            onClick={() =>
              void run(deleteOffer({ offerId: id }), () => {
                // The button stays busy until the list is up: this page is gone.
                toast({ title: `${code} deleted` });
                router.replace(OFFERS_PATH);
              })
            }
          >
            {busy ? "Deleting…" : "Delete offer"}
          </Button>
        }
      />
    </>
  );
}

/** Asks before it's done: Cancel, and the thing itself. */
function Confirm({
  open,
  title,
  line,
  failure,
  onClose,
  action,
}: {
  open: boolean;
  title: string;
  line: string;
  failure: string | null;
  onClose: () => void;
  action: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{line}</DialogDescription>
        </DialogHeader>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="glass" size="pill" onClick={onClose}>
            Cancel
          </Button>
          {action}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
