"use client";

import { useRef, useState, type ReactNode } from "react";
import { textCostCents, textDueAt } from "@/features/marketing/domain/campaign-text";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { daysWords } from "@/features/offers/components/admin/offer-words";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import { StopsNotice, UnsyncedNotice } from "./draft-parts";
import { teamTime } from "./screen-words";
import type { SendBlocker } from "./send-blockers";

/** Why a send was refused. `mayHaveGone`: nobody can say it didn't go out. */
export interface SendRefusal {
  words: string;
  mayHaveGone: boolean;
}

/** One line of the summary: its name, the answer, and a quieter line under it. */
function Row({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-5 py-3 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium wrap-anywhere">
        {value}
        {sub ? (
          <span className="mt-0.5 block text-[13px] font-normal text-muted-foreground">{sub}</span>
        ) : null}
      </dd>
    </div>
  );
}

/** The text that goes with it: to how many, when it starts, and what it costs. */
function SmsRow({
  text,
  recipients,
  emailAt,
  now,
}: {
  text: string;
  recipients: number;
  emailAt: Date;
  now: Date;
}) {
  if (recipients === 0) {
    return <Row label="SMS" value="Not sent" sub="No SMS subscribers in this audience" />;
  }
  const dueAt = textDueAt(emailAt);
  const cost = formatCents(textCostCents(text, recipients));
  return (
    <Row
      label="SMS"
      value={plural(recipients, "recipient")}
      sub={`${dueAt > emailAt ? `Starts ${teamTime(dueAt, now)}` : "Starts after the email"} · About ${cost}`}
    />
  );
}

/** What a send that failed is called. Only what's sure is said for sure. */
function refusalTitle(refusal: SendRefusal, scheduling: boolean): string {
  if (refusal.mayHaveGone) {
    return scheduling
      ? "The campaign may already be scheduled"
      : "The campaign may already be sending";
  }
  return scheduling ? "Campaign not scheduled" : "Campaign not sent";
}

/**
 * Review and send: everything about to happen, as a summary, and the one button that does it. It
 * opens only once nothing stops the campaign. When something does meanwhile (the offer was
 * deactivated, its time came too close) that sits at the top with its fix, in the button's place.
 * A send that fails says why here. `onSend` saves the draft first; it returns what went wrong, or
 * null.
 */
export function CampaignSendDialog({
  open,
  onOpenChange,
  audience,
  recipients,
  subject,
  offer,
  sms,
  goesAt,
  now,
  blockers,
  pending,
  missing,
  onFix,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The audience's name. */
  audience: string;
  recipients: number;
  subject: string;
  offer: CampaignOffer | null;
  /** Its text, as it's sent, and how many phones it reaches; null when it has none. */
  sms: { text: string; recipients: number } | null;
  /** Null: right away. */
  goesAt: Date | null;
  now: Date;
  blockers: SendBlocker[];
  /** Contact changes the email service doesn't have yet: the send goes without them. */
  pending: number;
  /** People of its audience the email service doesn't have yet. */
  missing: number;
  /** Once closed: takes them to what stops it. */
  onFix: (blocker: SendBlocker) => void;
  onSend: () => Promise<SendRefusal | null>;
}) {
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<SendRefusal | null>(null);
  const fixing = useRef<SendBlocker | null>(null);
  const stopped = blockers.length > 0;

  function change(next: boolean) {
    if (sending) return;
    setRefusal(null);
    onOpenChange(next);
  }

  async function send() {
    setSending(true);
    setRefusal(null);
    const problem = await onSend();
    setSending(false);
    if (problem === null) onOpenChange(false);
    else setRefusal(problem);
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          const blocker = fixing.current;
          if (!blocker) return;
          fixing.current = null;
          e.preventDefault();
          onFix(blocker);
        }}
      >
        <DialogHeader>
          <DialogTitle>{goesAt ? "Schedule campaign" : "Send campaign"}</DialogTitle>
          <DialogDescription>
            {goesAt ? "You can cancel it until it's sent." : "This can't be undone."}
          </DialogDescription>
        </DialogHeader>

        {stopped ? (
          <StopsNotice
            inDialog
            disabled={sending}
            stops={blockers}
            pending={pending}
            onFix={(blocker) => {
              // Nothing closes while it's sending: kept, this would move the cursor after the send.
              if (sending) return;
              fixing.current = blocker;
              change(false);
            }}
          />
        ) : refusal ? (
          <Notice
            tone="warning"
            role="alert"
            title={refusalTitle(refusal, goesAt !== null)}
            className="text-sm wrap-anywhere"
          >
            {refusal.words}
          </Notice>
        ) : null}
        {stopped ? null : (
          <UnsyncedNotice pending={pending} missing={missing} scheduled={goesAt !== null} />
        )}

        <dl className="divide-y divide-border border-y border-border">
          <Row label="Audience" value={audience} sub={plural(recipients, "recipient")} />
          <Row
            label="Offer"
            value={offer ? <Badge tone="offer">{offer.code}</Badge> : "No offer"}
            sub={offer ? `${offer.gives} · ${daysWords(offer, now)}` : null}
          />
          <Row label="Subject line" value={subject.trim() || "None"} />
          <Row label="Send time" value={goesAt ? teamTime(goesAt, now) : "Immediately"} />
          {sms ? <SmsRow {...sms} emailAt={goesAt ?? now} now={now} /> : null}
        </dl>

        <DialogFooter>
          <Button variant="glass" size="pill" onClick={() => change(false)} disabled={sending}>
            Cancel
          </Button>
          {stopped ? null : (
            <Button size="pill" disabled={sending} onClick={() => void send()}>
              {goesAt
                ? sending
                  ? "Scheduling…"
                  : "Schedule campaign"
                : sending
                  ? "Sending…"
                  : `Send to ${plural(recipients, "recipient")}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
