"use client";

import { useRef, useState } from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { offerForEmail } from "@/features/marketing/domain/campaign-offer";
import { WELCOME_SUBJECT, welcomeEmailContent } from "@/features/marketing/domain/welcome-email";
import type { CampaignOffer, WelcomeEmail } from "@/features/marketing/marketing.types";
import { saveWelcomeEmail } from "@/features/marketing/welcome.actions";
import { GlassColumns, GlassHeader, GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { AddAddressButton } from "./AddAddressButton";
import { EmailPreview } from "./EmailPreview";
import { focusField } from "./focus-field";
import { OfferPicker } from "./OfferPicker";
import { teamDay, welcomeLine } from "./screen-words";
import { NEEDS_SUPER_ADMIN } from "./send-blockers";

const OFFER_ID = "welcome-offer";
const ADDRESS_NOTICE_ID = "welcome-address";

/**
 * The welcome email: on or off, the offer in it, what came of it, and the email as people get it.
 * Each change saves at once. Without the company's mailing address nothing goes out, so that
 * comes first; an offer whose code doesn't work today leaves the email, and the page says so.
 */
export function WelcomeScreen({
  welcome,
  offers,
  canEditAddress,
  from,
  myFirstName,
  readAt,
}: {
  welcome: WelcomeEmail & { mailingAddress: string | null };
  /** The ones that can go in an email. */
  offers: CampaignOffer[];
  /** May this person add the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  from: string;
  myFirstName: string;
  /** When the page was read. */
  readAt: Date;
}) {
  const { toast } = useToast();
  const now = useNow(readAt);
  const { onAt, offer, offerProblem, mailingAddress } = welcome;
  const [turning, setTurning] = useState(false);
  /** The offer being saved: it stands in until the page has it. */
  const [picked, setPicked] = useState<{ id: string | null } | null>(null);
  const lastPick = useRef(0);
  const [wrong, setWrong] = useState<{ with: "switch" | "offer"; error: string } | null>(null);
  const on = onAt !== null;
  const offerId = picked ? picked.id : (offer?.id ?? null);

  /**
   * What went wrong, or null. The switch and the offer are saved apart: this page may be old, and
   * saving both would put back what someone else changed since.
   */
  async function save(
    change: { on: boolean } | { offerId: string | null }
  ): Promise<string | null> {
    setWrong(null);
    const result = await saveWelcomeEmail(change).catch(() => null);
    return result?.success ? null : (result?.error ?? "Couldn't reach the server. Try again.");
  }

  async function turn() {
    if (!on && mailingAddress === null) {
      const notice = document.getElementById(ADDRESS_NOTICE_ID);
      notice?.scrollIntoView({ block: "center" });
      (notice?.querySelector("button") ?? notice)?.focus({ preventScroll: true });
      return;
    }
    setTurning(true);
    const error = await save({ on: !on });
    setTurning(false);
    if (error) setWrong({ with: "switch", error });
    else toast({ title: on ? "The welcome email is off" : "The welcome email is on" });
  }

  /** Saved as it's picked; the arrow keys can pass several, so only the last one speaks. */
  async function pick(id: string | null) {
    const mine = ++lastPick.current;
    setPicked({ id });
    const error = await save({ offerId: id });
    if (mine !== lastPick.current) return;
    if (error === null) return void toast({ title: "Saved" });
    setPicked(null);
    setWrong({ with: "offer", error });
  }

  const comingUp = offer?.status === "COMING_UP";
  return (
    <>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title="Welcome email"
        meta={
          <>
            <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
            {onAt ? (
              <span className="text-meta text-foreground">Since {teamDay(onAt, now)}</span>
            ) : null}
          </>
        }
        actions={
          <Button
            type="button"
            size="pill"
            variant={on ? "glass" : "default"}
            disabled={turning}
            onClick={() => void turn()}
          >
            {turning ? "Saving…" : on ? "Turn it off" : "Turn it on"}
          </Button>
        }
      />
      <GlassColumns
        split="7/5"
        sticky
        sideLabel="The email"
        side={
          <EmailPreview
            from={from}
            subject={WELCOME_SUBJECT}
            // What people get today: without a code that doesn't work.
            content={welcomeEmailContent(offer && !offerProblem ? offerForEmail(offer, now) : null)}
            mailingAddress={mailingAddress}
            firstName={myFirstName}
          />
        }
      >
        {mailingAddress === null ? (
          <Notice
            id={ADDRESS_NOTICE_ID}
            tone="warning"
            tabIndex={-1}
            className="flex flex-col items-start gap-2.5 outline-none sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <p className="min-w-0 font-semibold">
              {on ? "It isn't going out. " : ""}
              {canEditAddress
                ? "Add the company's mailing address. Every marketing email has to show one."
                : NEEDS_SUPER_ADMIN}
            </p>
            {canEditAddress ? <AddAddressButton /> : null}
          </Notice>
        ) : offerProblem && !comingUp ? (
          <Notice
            tone="warning"
            className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <p className="min-w-0 font-semibold wrap-anywhere">
              {offerProblem}
              {on ? " Until then it goes without a code." : ""}
            </p>
            <Button type="button" variant="ink" size="pill-sm" onClick={() => focusField(OFFER_ID)}>
              Change the offer
            </Button>
          </Notice>
        ) : null}

        <GlassPanel>
          <p className="text-lead font-semibold text-balance">
            It goes to people an hour after they sign up on the website, if they haven&apos;t
            booked. Each person gets it once.
          </p>
          <p className="text-body">{welcomeLine(welcome)}</p>
          {wrong?.with === "switch" ? (
            <p role="alert" className="text-body font-semibold text-destructive">
              {wrong.error}
            </p>
          ) : null}
        </GlassPanel>

        <GlassPanel>
          <h2 className="text-lead font-semibold">The offer in it</h2>
          <OfferPicker
            id={OFFER_ID}
            offers={offers}
            current={offer}
            value={offerId}
            onChange={(id) => void pick(id)}
            now={now}
            error={wrong?.with === "offer" ? wrong.error : null}
          />
          {offerProblem && comingUp ? <Notice tone="note">{offerProblem}</Notice> : null}
        </GlassPanel>
      </GlassColumns>
    </>
  );
}
