"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { addInquiryNoteAction, replyToLeadAction } from "@/features/inquiries/inquiries.actions";
import { addTripNoteAction, logTripContactAction } from "@/features/trips/trip.actions";
import { SegmentedPills, type SegmentedOption } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { replyToTripGuestAction } from "../reply.actions";

/** What the reply is on: a lead (answering an unassigned one claims it) or a trip. */
type ReplyTarget = { kind: "lead"; inquiryId: string } | { kind: "trip"; tripId: string };

type Mode = "EMAIL" | "SMS" | "CALL" | "NOTE";

const MODES: SegmentedOption<Mode>[] = [
  { value: "EMAIL", label: "Email" },
  { value: "SMS", label: "Text" },
  { value: "CALL", label: "Log a call" },
  { value: "NOTE", label: "Note" },
];
/** Email and Text only: a call or a note isn't the viewer's to add (a broker's booked trip). */
const SENDS = MODES.filter((m) => m.value === "EMAIL" || m.value === "SMS");

/** The longest text: a few segments (the server checks it too). */
const SMS_MAX = 600;

type Result = { success: boolean; error?: string; message?: string };

/**
 * The reply box at the top of a timeline (PORTALS 9.3, 6.1 b): Email · Text
 * · Log a call · Note, a box, and Send. Email and Text go to the guest from
 * the app through the messaging module (a text only if they agreed to
 * texts); Log a call and Note stay on the timeline. On a lead, answering
 * marks it Replied, stops the reply-due alert, and claims it when it's
 * unassigned (an admin's).
 *
 * Mount it on the lead face and the trip page with the guest's contact;
 * `autoFocus` opens it ready to type (Reply from Trips or the bell's Needs you).
 */
export function ReplyBox({
  target,
  guestName,
  email,
  phone,
  canText,
  canNote = true,
  autoFocus = false,
}: {
  target: ReplyTarget;
  guestName: string;
  email: string | null;
  phone: string | null;
  /** Agreed to texts, and no STOP since. */
  canText: boolean;
  /** Log a call and Note change the record: a broker's trip takes them until it's booked. */
  canNote?: boolean;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const box = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<Mode>(
    email ? "EMAIL" : canText ? "SMS" : canNote ? "CALL" : "EMAIL"
  );
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // One key per reply: a double submit or a retried action sends it once.
  const [replyKey, setReplyKey] = useState(() => crypto.randomUUID());
  const first = guestName.trim().split(/\s+/)[0] || "the guest";

  useEffect(() => {
    if (!autoFocus) return;
    box.current?.scrollIntoView({ block: "center" });
    box.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const blocked =
    mode === "EMAIL" && !email
      ? `${first} has no email address.`
      : mode === "SMS" && !phone
        ? `${first} has no phone number.`
        : mode === "SMS" && !canText
          ? `${first} hasn't agreed to texts. Send an email instead.`
          : null;
  const placeholder =
    mode === "EMAIL"
      ? `Write to ${first}…`
      : mode === "SMS"
        ? `Text ${first}…`
        : mode === "CALL"
          ? "What did you talk about?"
          : "A note for the team";
  const verb = mode === "CALL" ? "Log the call" : mode === "NOTE" ? "Add note" : "Send";
  const tooLong = mode === "SMS" && text.trim().length > SMS_MAX;

  function call(): Promise<Result> {
    const t = text.trim();
    if (target.kind === "lead") {
      const inquiryId = target.inquiryId;
      return mode === "NOTE"
        ? addInquiryNoteAction({ inquiryId, content: t })
        : replyToLeadAction({ inquiryId, how: mode, text: t, replyKey });
    }
    const tripId = target.tripId;
    if (mode === "NOTE") return addTripNoteAction({ tripId, content: t });
    if (mode === "CALL") return logTripContactAction({ tripId, method: "PHONE", summary: t });
    return replyToTripGuestAction({ tripId, channel: mode, text: t, replyKey });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || blocked || tooLong) return;
    setBusy(true);
    try {
      const result = await call();
      if (result.success) {
        toast({ title: result.message ?? "Done" });
        setText("");
        setReplyKey(crypto.randomUUID());
        router.refresh();
      } else {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SegmentedPills
        label="Reply as"
        size="sm"
        options={canNote ? MODES : SENDS}
        value={mode}
        onChange={setMode}
      />
      <label htmlFor="reply-box" className="sr-only">
        {placeholder}
      </label>
      <Textarea
        id="reply-box"
        ref={box}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        rows={3}
        disabled={busy || blocked !== null}
        className="resize-y"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {blocked ??
            (tooLong
              ? `A text can be ${SMS_MAX} characters at most.`
              : mode === "SMS"
                ? `${text.trim().length}/${SMS_MAX}`
                : null)}
        </p>
        <Button
          type="submit"
          variant="glass"
          size="pill"
          disabled={busy || !text.trim() || blocked !== null || tooLong}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : mode === "EMAIL" || mode === "SMS" ? (
            <Send className="size-4" />
          ) : null}
          {verb}
        </Button>
      </div>
    </form>
  );
}
