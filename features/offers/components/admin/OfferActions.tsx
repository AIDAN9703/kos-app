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
import { offerGroup, OFFERS_PATH, turnedOnWords } from "./offer-words";

/**
 * One offer's buttons. The gold one is the next thing to do with it: copy its link while it works
 * or is coming up; turn it on, change its dates or raise its limit when it's over. Turning it off
 * is beside it in plain sight; a copy and Delete (only while no trip has it) are in the ⋯.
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
  const edit = `${OFFERS_PATH}/${id}/edit`;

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
      toast({ title: on ? turnedOnWords(offer, new Date()) : `${code} is off` });
    });

  function ask(what: "off" | "delete") {
    setFailure(null);
    setAsking(what);
  }

  let next: ReactNode = null;
  if (works) {
    next = <CopyOfferLink code={code} variant="default" />;
  } else if (canEdit && status === "TURNED_OFF") {
    next = (
      <Button type="button" size="pill" disabled={busy} onClick={() => void turn(true)}>
        {busy ? "Turning it on…" : "Turn it on"}
      </Button>
    );
  } else if (canEdit) {
    next = (
      <Button asChild size="pill">
        <Link href={edit}>{status === "ENDED" ? "Change the dates" : "Raise the limit"}</Link>
      </Button>
    );
  }

  return (
    <>
      {next}
      {emailHref ? (
        <Button asChild variant="glass" size="pill">
          <Link href={emailHref}>Email this offer</Link>
        </Button>
      ) : null}
      {canEdit && status !== "TURNED_OFF" && status !== "ENDED" ? (
        <Button type="button" variant="glass" size="pill" onClick={() => ask("off")}>
          Turn it off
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
              aria-label={`More for ${code}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem asChild>
              <Link href={`${OFFERS_PATH}/new?from=${id}`}>Copy into a new offer</Link>
            </DropdownMenuItem>
            {!offer.locked ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => ask("delete")}
                >
                  Delete
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {failure && asking === null ? (
        <p role="alert" className="basis-full text-meta text-destructive">
          {failure}
        </p>
      ) : null}

      <Confirm
        open={asking === "off"}
        title={`Turn ${code} off?`}
        line={
          offer.used > 0
            ? `Nobody new can use it. The ${plural(offer.used, "trip")} that ${offer.used === 1 ? "has" : "have"} it keep${offer.used === 1 ? "s" : ""} the price.`
            : "Nobody can use it until you turn it on again."
        }
        failure={failure}
        onClose={() => setAsking(null)}
        keep="Leave it on"
        action={
          <Button type="button" size="pill" disabled={busy} onClick={() => void turn(false)}>
            {busy ? "Turning it off…" : "Turn it off"}
          </Button>
        }
      />
      <Confirm
        open={asking === "delete"}
        title={`Delete ${code}?`}
        line="No trip has it. This can't be undone."
        failure={failure}
        onClose={() => setAsking(null)}
        keep="Keep it"
        action={
          <Button
            type="button"
            variant="destructive"
            size="pill"
            disabled={busy}
            onClick={() =>
              void run(deleteOffer({ offerId: id }), () => {
                // The button stays busy until the list is up: this page is gone.
                toast({ title: `${code} is deleted` });
                router.replace(OFFERS_PATH);
              })
            }
          >
            {busy ? "Deleting…" : "Delete it"}
          </Button>
        }
      />
    </>
  );
}

/** A question with two buttons: the way back, and the thing itself. */
function Confirm({
  open,
  title,
  line,
  failure,
  onClose,
  keep,
  action,
}: {
  open: boolean;
  title: string;
  line: string;
  failure: string | null;
  onClose: () => void;
  keep: string;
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
          <p role="alert" className="text-meta text-destructive">
            {failure}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="glass" size="pill" onClick={onClose}>
            {keep}
          </Button>
          {action}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
