"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, FileText, Phone } from "lucide-react";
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import {
  CONTACT_METHODS,
  INQUIRY_CLOSE_REASONS,
  type ContactMethod,
  type InquiryCloseReason,
  type InquiryStatus,
} from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import type { StaffOption } from "@/features/trips/components/board/AssignedCell";
import {
  addInquiryNoteAction,
  assignInquiryAction,
  claimInquiryAction,
  closeInquiryAction,
  recordInquiryReplyAction,
  reopenInquiryAction,
} from "../inquiries.actions";
import { CLOSE_REASON_LABELS, CONTACT_METHOD_LABELS } from "./inquiry-presentation";

/** Runs an action, toasts its result and refreshes the page. */
function useRun() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<ActionResponse<null>>, onDone?: () => void) =>
    startTransition(async () => {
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

const GLASS = "h-9 rounded-full border-0 px-4";

/**
 * The inquiry page's header actions (rule 5): claim an unassigned one, assign
 * it (admins), start a trip from it, close it with a reason, or reopen it.
 */
export function InquiryActions({
  inquiryId,
  status,
  assignedId,
  assignedName,
  viewerId,
  canEdit,
  canAssign,
  staff,
  newTripHref,
  tripHref,
}: {
  inquiryId: string;
  status: InquiryStatus;
  assignedId: string | null;
  assignedName: string | null;
  viewerId: string;
  canEdit: boolean;
  canAssign: boolean;
  staff: StaffOption[];
  /** The trip composer, started from this inquiry. */
  newTripHref: string;
  /** The trip it became, once converted. */
  tripHref: string | null;
}) {
  const { pending, run } = useRun();
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState<InquiryCloseReason>("NO_ANSWER");
  const [note, setNote] = useState("");
  const open = status === "NEW" || status === "REPLIED";

  return (
    <>
      {assignedId === null ? (
        <Button
          variant={canEdit ? "glass" : "default"}
          className={canEdit ? GLASS : "h-9 rounded-full px-4 font-semibold"}
          disabled={pending}
          onClick={() => run(() => claimInquiryAction(inquiryId))}
        >
          Claim
        </Button>
      ) : null}

      {canAssign ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="glass" className={`${GLASS} gap-1.5`} disabled={pending}>
              {assignedId ? `Assigned to ${assignedId === viewerId ? "you" : (assignedName ?? "Staff")}` : "Assign"}
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>{assignedId ? "Reassign" : "Assign to"}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {staff.map((s) => (
              <DropdownMenuItem
                key={s.userId}
                disabled={s.userId === assignedId}
                onClick={() => run(() => assignInquiryAction(inquiryId, s.userId))}
              >
                <span className="truncate">
                  {s.name}
                  {s.userId === viewerId ? " (you)" : ""}
                </span>
                {s.userId === assignedId ? <CheckCircle2 className="ml-auto size-4 text-success" /> : null}
              </DropdownMenuItem>
            ))}
            {assignedId ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => run(() => assignInquiryAction(inquiryId, null))}>
                  Unassign
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      {canEdit && open ? (
        <Button variant="glass" className={GLASS} disabled={pending} onClick={() => setClosing(true)}>
          Close
        </Button>
      ) : null}
      {canEdit && status === "CLOSED" ? (
        <Button variant="glass" className={GLASS} disabled={pending} onClick={() => run(() => reopenInquiryAction(inquiryId))}>
          Reopen
        </Button>
      ) : null}
      {canEdit && open ? (
        <Button asChild className="h-9 rounded-full px-4 font-semibold">
          <Link href={newTripHref}>Start a trip</Link>
        </Button>
      ) : null}
      {tripHref ? (
        <Button asChild variant="glass" className={GLASS}>
          <Link href={tripHref}>Open the trip</Link>
        </Button>
      ) : null}

      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>Close this inquiry</DialogTitle>
            <DialogDescription>It leaves the to-do list. You can reopen it later.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Why</Label>
              <Select value={reason} onValueChange={(v) => setReason(v as InquiryCloseReason)}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INQUIRY_CLOSE_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {CLOSE_REASON_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Note (optional)</Label>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Anything the team should know"
                rows={2}
                className="resize-none rounded-xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setClosing(false)} className="rounded-xl">
              Cancel
            </Button>
            <Button
              disabled={pending}
              className="rounded-xl"
              onClick={() =>
                run(
                  () => closeInquiryAction({ inquiryId, reason, note }),
                  () => {
                    setClosing(false);
                    setNote("");
                  }
                )
              }
            >
              {pending ? "Closing…" : "Close inquiry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * The two timeline verbs, where the timeline is: log a reply (the first one
 * stops the 24-hour reminder, rule 5.3) and add a note.
 */
export function InquiryComposer({ inquiryId }: { inquiryId: string }) {
  const { pending, run } = useRun();
  const [dialog, setDialog] = useState<"reply" | "note" | null>(null);
  const [method, setMethod] = useState<ContactMethod>("PHONE");
  const [text, setText] = useState("");
  const done = () => {
    setDialog(null);
    setText("");
  };

  return (
    <>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button variant="glass" size="sm" className="h-8 gap-1.5 border-0 px-3 text-xs" onClick={() => setDialog("reply")}>
          <Phone className="h-3.5 w-3.5" />
          Log a reply
        </Button>
        <Button variant="glass" size="sm" className="h-8 gap-1.5 border-0 px-3 text-xs" onClick={() => setDialog("note")}>
          <FileText className="h-3.5 w-3.5" />
          Note
        </Button>
      </div>

      <Dialog open={dialog === "reply"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>Log a reply</DialogTitle>
            <DialogDescription>The first reply stops the 24-hour reminder.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>How</Label>
              <Select value={method} onValueChange={(v) => setMethod(v as ContactMethod)}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONTACT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {CONTACT_METHOD_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>What you told them</Label>
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Sent three boats for the 14th, waiting to hear back"
                rows={3}
                className="resize-none rounded-xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)} className="rounded-xl">
              Cancel
            </Button>
            <Button
              disabled={pending || !text.trim()}
              className="rounded-xl"
              onClick={() => run(() => recordInquiryReplyAction({ inquiryId, method, summary: text }), done)}
            >
              {pending ? "Saving…" : "Log reply"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "note"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>Add a note</DialogTitle>
            <DialogDescription>Only staff see notes.</DialogDescription>
          </DialogHeader>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Prefers a captained boat, flexible on the date"
            rows={3}
            className="resize-none rounded-xl"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)} className="rounded-xl">
              Cancel
            </Button>
            <Button
              disabled={pending || !text.trim()}
              className="rounded-xl"
              onClick={() => run(() => addInquiryNoteAction({ inquiryId, content: text }), done)}
            >
              {pending ? "Saving…" : "Add note"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
