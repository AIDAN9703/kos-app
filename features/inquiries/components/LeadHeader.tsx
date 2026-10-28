"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, MoreHorizontal, Ship } from "lucide-react";
import { CopyableText } from "@/shared/admin/components/CopyableText";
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
import { Label } from "@/shared/components/ui/label";
import { Textarea } from "@/shared/components/ui/textarea";
import { INQUIRY_CLOSE_REASONS, type InquiryCloseReason, type InquiryStatus } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { adminInitials } from "@/shared/lib/utils/people-display";
import {
  assignInquiryAction,
  claimInquiryAction,
  closeInquiryAction,
  reopenInquiryAction,
} from "../inquiries.actions";
import { CLOSE_REASON_LABELS } from "./inquiry-presentation";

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

const Dot = () => (
  <span className="text-muted-foreground" aria-hidden>
    ·
  </span>
);

const GOLD = "h-11 rounded-full px-[22px] font-semibold shadow-[0_10px_28px_-12px_var(--primary)]";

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
}

/**
 * The lead face's header (PORTALS 9.3): the trip page's anatomy with "Lead"
 * where the number goes. The boat they asked about behind it, their name
 * (to their person page) and only "Created X ago" under it; on the right
 * one gold button (Reply, then Build the trip) and ⋯ with Close and Reopen.
 * Under it, one line: email · phone · Assigned to. The budget shows once, in
 * the money card (LeadFaceScreen).
 */
export function LeadHeader(p: LeadHeaderProps) {
  const { pending, run } = useRun();
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState<InquiryCloseReason>("NO_ANSWER");
  const [note, setNote] = useState("");
  const open = p.status === "NEW" || p.status === "REPLIED";
  const phone = formatPhoneNumberForDisplay(p.phone);

  const gold = !open ? null : !p.replied && p.canReply ? (
    <Button type="button" className={GOLD} onClick={focusReply}>
      Reply
    </Button>
  ) : p.canEdit ? (
    <Button asChild className={GOLD}>
      <Link href={p.buildHref}>Build the trip</Link>
    </Button>
  ) : null;

  return (
    <section aria-labelledby="lead-name" className="glass-panel relative isolate mb-5 overflow-hidden p-0">
      <div aria-hidden className="absolute inset-y-0 right-0 -z-10 w-full md:w-[64%]">
        {p.boatImage ? (
          <Image src={p.boatImage} alt="" fill priority sizes="(min-width: 768px) 64vw, 100vw" className="object-cover object-[50%_45%]" />
        ) : (
          <span className="absolute right-10 top-8 hidden md:block">
            <Ship className="size-16 text-foreground/10" />
          </span>
        )}
        {/* Fade into the panel on the left and bottom so the words sit on dark water. */}
        <div className="absolute inset-0 bg-linear-to-r from-background via-background/55 to-transparent" />
        <div className="absolute inset-0 bg-linear-to-t from-background via-background/80 to-transparent" />
      </div>
      <div className="absolute inset-0 -z-20 bg-background" />

      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 px-5 pb-5 pt-28 md:px-8 md:pt-[116px]">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Lead</p>
          <h1 id="lead-name" className="truncate text-3xl font-semibold tracking-tight text-foreground md:text-[38px]">
            {p.guestHref ? (
              <Link href={p.guestHref} className="underline-offset-4 hover:underline">
                {p.guestName}
              </Link>
            ) : (
              p.guestName
            )}
          </h1>
          <p className="text-[13px] text-muted-foreground">{p.created}</p>
        </div>

        <div className="flex w-full flex-col items-stretch gap-3.5 md:w-auto md:items-end">
          <div className="flex items-center gap-2">
            {gold ? <div className="flex-1 md:flex-none [&>*]:w-full md:[&>*]:w-auto">{gold}</div> : null}
            {p.canEdit ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="glass"
                    size="icon"
                    className="size-11 shrink-0 rounded-full border-0"
                    aria-label="More actions"
                    disabled={pending}
                  >
                    <MoreHorizontal className="size-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52 rounded-xl">
                  {open ? (
                    <DropdownMenuItem className="text-destructive" onSelect={() => setClosing(true)}>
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
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-glass-border px-3 py-2.5 text-sm md:px-5">
        {p.email ? (
          <CopyableText value={p.email} label="email" className="text-sm text-foreground" />
        ) : (
          <span className="text-muted-foreground">No email</span>
        )}
        {phone ? (
          <>
            <Dot />
            <CopyableText value={phone} label="phone" className="text-sm text-foreground" />
          </>
        ) : null}
        <Dot />
        {p.canAssign && p.staff.length > 0 ? (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={pending}
                className="inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 font-semibold text-foreground transition-colors hover:bg-foreground/10"
              >
                {p.assigned ? `Assigned to ${p.assigned.name}` : "Unassigned"}
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-72 w-56 overflow-y-auto rounded-xl">
              {p.staff.map((s) => (
                <DropdownMenuItem
                  key={s.userId}
                  onSelect={() => {
                    if (s.userId !== p.assigned?.userId) run(() => assignInquiryAction(p.inquiryId, s.userId));
                  }}
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[10px] font-semibold text-foreground">
                    {adminInitials(s.name) || "?"}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {s.name}
                    {s.userId === p.viewerId ? " (me)" : ""}
                  </span>
                  {s.userId === p.assigned?.userId ? <Check className="size-4" /> : null}
                </DropdownMenuItem>
              ))}
              {p.assigned ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => run(() => assignInquiryAction(p.inquiryId, null))}>
                    Unassign
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : p.assigned ? (
          <span className="font-semibold">
            Assigned to {p.assigned.userId === p.viewerId ? "you" : p.assigned.name}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="text-muted-foreground">Unassigned</span>
            <Button
              variant="glass"
              size="sm"
              className="h-7 rounded-full border-0 px-3 text-xs"
              disabled={pending}
              onClick={() => run(() => claimInquiryAction(p.inquiryId))}
            >
              Claim
            </Button>
          </span>
        )}
      </div>

      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Close this lead</DialogTitle>
            <DialogDescription>It moves to Closed. You can reopen it later.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Why</Label>
              <div role="radiogroup" aria-label="Why" className="flex flex-wrap gap-1.5">
                {INQUIRY_CLOSE_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={reason === r}
                    onClick={() => setReason(r)}
                    className={cn(
                      "h-9 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
                      reason === r
                        ? "bg-glass-strong text-foreground ring-1 ring-inset ring-glass-border"
                        : "bg-glass-inset text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {CLOSE_REASON_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="close-note">Note (optional)</Label>
              <Textarea
                id="close-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Anything the team should know"
                rows={2}
                className="resize-none rounded-xl"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="glass" className="rounded-full border-0" onClick={() => setClosing(false)}>
              Cancel
            </Button>
            <Button
              type="button"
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
    </section>
  );
}
