"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { ReasonChips } from "@/features/payments/components/staff/ReasonChips";
import {
  assignLock,
  assignOptions,
  type AssignChoices,
} from "@/features/pipeline/domain/assign-picker";
import { AssigneeControl } from "@/features/trips/components/shared/Assignee";
import { ContactLine } from "@/features/trips/components/shared/ContactLine";
import { GLASS_HERO_SIZES, GlassHero, RecordTitle } from "@/shared/admin/components/glass";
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
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Field } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import {
  INQUIRY_CLOSE_REASONS,
  type InquiryCloseReason,
  type InquiryStatus,
} from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { assignInquiryAction, closeInquiryAction, reopenInquiryAction } from "../inquiries.actions";
import { CLOSE_REASON_LABELS } from "./inquiry-presentation";
import { InquiryStatusChip } from "./InquiryStatusChip";

/** Runs a lead action, toasts what happened and refreshes the page. */
function useRun() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const run = (action: () => Promise<ActionResponse<null>>, onDone?: () => void) =>
    start(async () => {
      const result = await action();
      if (result.success) {
        if (result.message) toast({ title: result.message });
        onDone?.();
        router.refresh();
      } else {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      }
    });
  return { pending, run };
}

/** Focuses the reply box below (the gold Reply). */
function focusReply() {
  const box = document.getElementById("reply-box");
  box?.scrollIntoView({ block: "center", behavior: "smooth" });
  (box as HTMLTextAreaElement | null)?.focus({ preventScroll: true });
}

export interface LeadHeaderProps {
  inquiryId: string;
  status: InquiryStatus;
  /** Replied already: Build the trip is the gold button, not Reply. */
  replied: boolean;
  guestName: string;
  /** Their person page (admins). */
  guestHref: string | null;
  /** "Created 3 days ago". */
  created: string;
  boatImage: string | null;
  email: string | null;
  phone: string | null;
  assigned: { userId: string; name: string } | null;
  viewerId: string;
  /** Who it can be assigned to (the admin portal's inquiry:assign), else null. */
  assign: AssignChoices | null;
  canAssign: boolean;
  canEdit: boolean;
  /** The composer, started from this lead; null when the viewer can't build it (canBuild). */
  buildHref: string | null;
  /** The page above: the trips board. */
  backHref: string;
}

/**
 * The lead face's header (PORTALS 9.3), a GlassHero laid out like the
 * trip's: the boat they asked about fading in on the right; RecordTitle with
 * the back arrow, "Lead" with its status and "Created X ago" where a trip
 * has its number, then their name (to their person page); on the right the
 * verbs: Reply in gold until someone has replied, Build the trip (gold once
 * they have, quiet before, for a lead taken by phone), and ⋯ with Close and
 * Reopen. Along the bottom, the trip's contact line: email, phone and
 * Assigned to (a broker's lead reads only for a plain admin: assignLock).
 * What they asked, the budget among it, is in the panel below.
 */
export function LeadHeader(p: LeadHeaderProps) {
  const { pending, run } = useRun();
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState<InquiryCloseReason>("NO_ANSWER");
  const [note, setNote] = useState("");
  const open = p.status === "NEW" || p.status === "REPLIED";
  const phone = formatPhoneNumberForDisplay(p.phone);
  const replyFirst = open && !p.replied && p.canEdit;
  const buildHref = open && p.canEdit ? p.buildHref : null;
  const assigned = p.assigned && { ...p.assigned, broker: p.assign?.assignedBroker ?? false };

  return (
    <GlassHero
      labelledBy="lead-name"
      photo={
        p.boatImage ? (
          <Image
            src={p.boatImage}
            alt=""
            fill
            priority
            sizes={GLASS_HERO_SIZES}
            className="object-cover object-[50%_45%]"
          />
        ) : undefined
      }
    >
      {/* The trip header's layout; with no number to show, the verbs sit beside the name from sm. */}
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:justify-between">
        <RecordTitle
          id="lead-name"
          back={p.backHref}
          className="flex-1"
          above={
            <>
              <span className="font-semibold text-foreground/80">Lead</span>
              <InquiryStatusChip status={p.status} />
              {/* A phone puts "Created" on its own line, without the dot. */}
              <span aria-hidden className="hidden sm:inline">
                ·
              </span>
              <span className="basis-full sm:basis-auto">{p.created}</span>
            </>
          }
          title={
            p.guestHref ? (
              <Link href={p.guestHref} className="underline-offset-4 hover:underline">
                {p.guestName}
              </Link>
            ) : (
              p.guestName
            )
          }
        />

        {replyFirst || p.canEdit ? (
          // A phone gives the gold button the room that's left.
          <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
            {replyFirst ? (
              <Button
                type="button"
                size="pill"
                className="h-11 flex-1 sm:flex-none"
                onClick={focusReply}
              >
                Reply
              </Button>
            ) : null}
            {buildHref ? (
              <Button
                asChild
                variant={replyFirst ? "glass" : "default"}
                size="pill"
                className="h-11 flex-1 sm:flex-none"
              >
                <Link href={buildHref}>Build the trip</Link>
              </Button>
            ) : null}
            {p.canEdit ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  {/* As tall as the buttons beside it. */}
                  <Button
                    type="button"
                    variant="glass"
                    size="icon-round"
                    className="size-11 shrink-0"
                    aria-label="More actions"
                    disabled={pending}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {open ? (
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setClosing(true)}
                    >
                      Close the lead
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onSelect={() => run(() => reopenInquiryAction(p.inquiryId))}>
                      Reopen
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        ) : null}
      </div>

      <ContactLine
        email={p.email}
        phone={phone}
        assignee={
          <AssigneeControl
            assigned={assigned}
            staff={
              p.canAssign && p.assign
                ? assignOptions(p.assign.admins, p.assign.clientBroker, p.assign.movesBrokers)
                : []
            }
            viewerId={p.viewerId}
            canAssign={p.canAssign}
            lock={p.assign && assignLock(assigned, p.assign.movesBrokers, "lead")}
            busy={pending}
            onAssign={(userId) => run(() => assignInquiryAction(p.inquiryId, userId))}
          />
        }
      />

      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Close this lead</DialogTitle>
            <DialogDescription>It moves to Closed. You can reopen it later.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Field label="Why">
              <ReasonChips
                label="Why"
                options={INQUIRY_CLOSE_REASONS}
                labels={CLOSE_REASON_LABELS}
                value={reason}
                onChange={setReason}
              />
            </Field>
            <Field label="Note" htmlFor="close-note" optional>
              <Textarea
                id="close-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Booked with another company for the same day"
                rows={2}
                className="resize-none"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="glass" size="pill" onClick={() => setClosing(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="pill"
              disabled={pending}
              onClick={() =>
                run(
                  () => closeInquiryAction({ inquiryId: p.inquiryId, reason, note }),
                  () => {
                    setClosing(false);
                    setNote("");
                  }
                )
              }
            >
              {pending ? "Closing…" : "Close lead"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </GlassHero>
  );
}
