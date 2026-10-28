"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { ReasonChips } from "@/features/payments/components/staff/ReasonChips";
import { AssigneeControl } from "@/features/trips/components/shared/Assignee";
import { ContactLine } from "@/features/trips/components/shared/ContactLine";
import { BackButton } from "@/shared/admin/components/BackButton";
import { GLASS_HERO_SIZES, GlassHero } from "@/shared/admin/components/glass";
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
import {
  assignInquiryAction,
  claimInquiryAction,
  closeInquiryAction,
  reopenInquiryAction,
} from "../inquiries.actions";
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
  /** Replied already: the gold button is Build the trip. */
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
  staff: { userId: string; name: string }[];
  canAssign: boolean;
  canEdit: boolean;
  canReply: boolean;
  /** The composer, started from this lead. */
  buildHref: string;
  /** The page above: the trips board. */
  backHref: string;
}

/**
 * The lead face's header (PORTALS 9.3), a GlassHero laid out like the
 * trip's: the boat they asked about fading in on the right; the back arrow,
 * "Lead" with its status and "Created X ago" where a trip has its number,
 * then their name (to their person page); on the right one gold button
 * (Reply, then Build the trip) and ⋯ with Close and Reopen. Along the
 * bottom, the trip's contact line: email, phone and Assigned to. The budget
 * shows once, in the money card (LeadFaceScreen).
 */
export function LeadHeader(p: LeadHeaderProps) {
  const { pending, run } = useRun();
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState<InquiryCloseReason>("NO_ANSWER");
  const [note, setNote] = useState("");
  const open = p.status === "NEW" || p.status === "REPLIED";
  const phone = formatPhoneNumberForDisplay(p.phone);

  const gold = !open ? null : !p.replied && p.canReply ? (
    <Button
      type="button"
      className="h-11 rounded-full px-6 text-[15px] font-semibold"
      onClick={focusReply}
    >
      Reply
    </Button>
  ) : p.canEdit ? (
    <Button asChild className="h-11 rounded-full px-6 text-[15px] font-semibold">
      <Link href={p.buildHref}>Build the trip</Link>
    </Button>
  ) : null;

  return (
    <GlassHero
      labelledBy="lead-name"
      className="mb-5"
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
      <div className="flex flex-col gap-6 p-5 sm:flex-row sm:items-end sm:justify-between md:p-7">
        <div className="flex min-w-0 items-start gap-3 md:gap-4">
          <BackButton href={p.backHref} />
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground/80">Lead</span>
              <InquiryStatusChip status={p.status} />
              {/* A phone puts "Created" on its own line, without the dot. */}
              <span aria-hidden className="hidden sm:inline">
                ·
              </span>
              <span className="basis-full sm:basis-auto">{p.created}</span>
            </div>
            <h1
              id="lead-name"
              className="truncate text-3xl font-semibold tracking-tight text-foreground md:text-[36px] md:leading-[1.15]"
            >
              {p.guestHref ? (
                <Link href={p.guestHref} className="underline-offset-4 hover:underline">
                  {p.guestName}
                </Link>
              ) : (
                p.guestName
              )}
            </h1>
          </div>
        </div>

        {gold || p.canEdit ? (
          <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
            {/* A phone gives the gold button the full width. */}
            {gold ? (
              <div className="flex-1 sm:flex-none [&>*]:w-full sm:[&>*]:w-auto">{gold}</div>
            ) : null}
            {p.canEdit ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="glass"
                    size="icon"
                    className="size-11 shrink-0 border-0"
                    aria-label="More actions"
                    disabled={pending}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52 rounded-xl">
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
            assigned={p.assigned}
            staff={p.canAssign ? p.staff : []}
            viewerId={p.viewerId}
            canAssign={p.canAssign}
            busy={pending}
            onAssign={(userId) => run(() => assignInquiryAction(p.inquiryId, userId))}
            onClaim={() => run(() => claimInquiryAction(p.inquiryId))}
          />
        }
      />

      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="rounded-2xl sm:max-w-md">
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
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="glass"
              className="border-0"
              onClick={() => setClosing(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="rounded-full px-5 font-semibold"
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
