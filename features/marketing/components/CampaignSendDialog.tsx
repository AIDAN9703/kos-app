"use client";

import { useRef, useState, type ReactNode } from "react";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { daysWords } from "@/features/offers/components/admin/offer-words";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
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
import { newContactsLine, people, teamTime } from "./screen-words";
import type { SendBlocker } from "./send-blockers";
import { SyncContactsButton } from "./SyncContactsButton";

/** Why a send was refused. `mayHaveGone`: nobody can say it didn't go out. */
export interface SendRefusal {
  words: string;
  mayHaveGone: boolean;
}

const long = (words: string): ReactNode => <span className="wrap-anywhere">{words}</span>;

/**
 * Review and send: everything about to happen, on one card, and the one button that does it. It
 * opens only once nothing stops the campaign. When something does meanwhile (the offer was turned
 * off, its time came too close) it says that instead, and Fix it goes there. A send that fails
 * says why here, and "It didn't go out." only when that's sure. `onSend` saves the draft first; it
 * returns what went wrong, or null.
 */
export function CampaignSendDialog({
  open,
  onOpenChange,
  audience,
  recipients,
  subject,
  offer,
  goesAt,
  from,
  now,
  blockers,
  newContacts,
  pending,
  onFix,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The list's name. */
  audience: string;
  recipients: number;
  subject: string;
  offer: CampaignOffer | null;
  /** Null: right away. */
  goesAt: Date | null;
  from: string;
  now: Date;
  blockers: SendBlocker[];
  /** People on the list whom the email service doesn't have yet: they'd miss it. */
  newContacts: number;
  /** Every change it doesn't have yet. */
  pending: number;
  /** Once closed: takes them to what stops it. */
  onFix: () => void;
  onSend: () => Promise<SendRefusal | null>;
}) {
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<SendRefusal | null>(null);
  const fixing = useRef(false);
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
          if (!fixing.current) return;
          fixing.current = false;
          e.preventDefault();
          onFix();
        }}
      >
        <DialogHeader>
          <DialogTitle>{goesAt ? "Schedule it?" : "Send it now?"}</DialogTitle>
          <DialogDescription>
            {goesAt
              ? "You can cancel it until it goes out."
              : "Once it starts going out, it can't be called back."}
          </DialogDescription>
        </DialogHeader>

        {stopped ? (
          <Notice tone="warning" role="alert">
            <ul className="flex flex-col gap-1.5 font-semibold">
              {blockers.map((b) => (
                <li key={b.message}>{long(b.message)}</li>
              ))}
            </ul>
          </Notice>
        ) : refusal ? (
          <Notice
            tone="warning"
            role="alert"
            title={
              !refusal.mayHaveGone
                ? "It didn't go out."
                : goesAt
                  ? "It may be scheduled already."
                  : "It may be going out already."
            }
          >
            {long(refusal.words)}
          </Notice>
        ) : null}

        <KeyValueList>
          <KeyValueRow label="To" value={long(`${audience}, ${people(recipients)}`)} />
          <KeyValueRow label="Subject" value={long(subject.trim() || "None yet")} />
          <KeyValueRow
            label="Offer"
            value={
              offer ? (
                <span className="flex flex-col items-end gap-1">
                  <Badge tone="offer">{offer.code}</Badge>
                  <span>{offer.gives}</span>
                  <span className="text-meta font-normal">{daysWords(offer, now)}</span>
                </span>
              ) : (
                "No offer"
              )
            }
          />
          <KeyValueRow label="Goes out" value={goesAt ? teamTime(goesAt, now) : "Right away"} />
          <KeyValueRow label="From" value={long(from)} />
        </KeyValueList>

        {!stopped && newContacts > 0 ? (
          <Notice tone="note" className="flex flex-col items-start gap-2.5">
            {newContactsLine(newContacts)}
            <SyncContactsButton pending={pending} />
          </Notice>
        ) : null}

        <DialogFooter>
          <Button variant="glass" size="pill" onClick={() => change(false)} disabled={sending}>
            Keep editing
          </Button>
          {stopped ? (
            <Button
              size="pill"
              disabled={sending}
              onClick={() => {
                fixing.current = true;
                change(false);
              }}
            >
              Fix it
            </Button>
          ) : (
            <Button size="pill" disabled={sending} onClick={() => void send()}>
              {goesAt
                ? sending
                  ? "Scheduling…"
                  : "Schedule it"
                : sending
                  ? "Sending…"
                  : `Send to ${people(recipients)}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
