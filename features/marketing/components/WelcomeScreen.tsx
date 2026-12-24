"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useNow } from "@/features/admin/hooks/useNow";
import { offerForEmail } from "@/features/marketing/domain/campaign-offer";
import { ADDRESS_MISSING } from "@/features/marketing/domain/campaign-rules";
import {
  WELCOME_AFTER_HOURS,
  WELCOME_SUBJECT,
  welcomeEmailContent,
} from "@/features/marketing/domain/welcome-email";
import type { CampaignOffer, WelcomeEmail } from "@/features/marketing/marketing.types";
import { saveWelcomeEmail } from "@/features/marketing/welcome.actions";
import { OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import {
  GlassColumns,
  GlassFigure,
  GlassHeader,
  GlassPanel,
} from "@/shared/admin/components/glass";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { plural } from "@/shared/lib/utils/plural";
import { DraftSection, focusStop, stopsAbout, StopsNotice } from "./draft-parts";
import { EmailPreview } from "./EmailPreview";
import { focusField } from "./focus-field";
import { OfferPicker } from "./OfferPicker";
import { teamDay } from "./screen-words";
import { NEEDS_SUPER_ADMIN, type SendBlocker } from "./send-blockers";

const OFFER_ID = "offer";

/** Who gets it and when: the same for every welcome email, so there's nothing to set. */
const DELIVERY = [
  { label: "Audience", value: "New sign-ups with no booking" },
  { label: "Send time", value: `${plural(WELCOME_AFTER_HOURS, "hour")} after sign-up` },
  { label: "Frequency", value: "Once per customer" },
];

/** One of the welcome email's numbers. */
function Figure({ label, value, line }: { label: string; value: number; line?: ReactNode }) {
  return (
    <GlassFigure
      label={label}
      value={<span className="text-2xl tracking-tight">{value.toLocaleString("en-US")}</span>}
      line={line}
      className="border-glass-border not-first:border-l"
    />
  );
}

/**
 * The welcome email, laid out as a campaign's draft: on or off, what came of it, its offer, and
 * the email as people get it. Each change saves at once. Without the company's mailing address
 * nothing goes out, so that comes first; an offer whose code doesn't work today leaves the email,
 * and the page says so.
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
  const router = useRouter();
  const { toast } = useToast();
  const now = useNow(readAt);
  const { onAt, offer, offerProblem, mailingAddress, sent, booked } = welcome;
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
    if (!on && mailingAddress === null) return focusStop();
    setTurning(true);
    const error = await save({ on: !on });
    setTurning(false);
    if (error) setWrong({ with: "switch", error });
    else toast({ title: on ? "Welcome email turned off" : "Welcome email turned on" });
  }

  /** Saved as it's picked; the arrow keys can pass several, so only the last one speaks. */
  async function pick(id: string | null) {
    const mine = ++lastPick.current;
    setPicked({ id });
    const error = await save({ offerId: id });
    if (mine !== lastPick.current) return;
    if (error === null) return void toast({ title: "Offer updated" });
    setPicked(null);
    setWrong({ with: "offer", error });
  }

  /** A code that starts later isn't wrong: the panel says so, and nothing has to change. */
  const comingUp = offer?.status === "COMING_UP";
  const badOffer = offerProblem && !comingUp ? offerProblem : null;
  const stops: SendBlocker[] =
    mailingAddress === null
      ? [
          {
            kind: "address",
            canFix: canEditAddress,
            message: `${on ? "The welcome email isn't being sent. " : ""}${canEditAddress ? ADDRESS_MISSING : NEEDS_SUPER_ADMIN}`,
          },
        ]
      : badOffer
        ? [
            {
              kind: "field",
              section: "OFFER",
              field: OFFER_ID,
              what: "Offer unavailable",
              missing: false,
              message: `${badOffer}${on ? " Until then, the welcome email is sent without it." : ""}`,
            },
          ]
        : [];
  return (
    <>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title="Welcome email"
        meta={
          <>
            <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
            {onAt ? <span className="text-[13px]">Since {teamDay(onAt, now)}</span> : null}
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
            {turning ? "Saving…" : on ? "Turn off" : "Turn on"}
          </Button>
        }
      />
      <GlassColumns
        split="7/5"
        sticky
        sideLabel="Email preview"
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
        <StopsNotice stops={stops} pending={0} onFix={() => focusField(OFFER_ID)} />
        {wrong?.with === "switch" ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {wrong.error}
          </p>
        ) : null}

        {on || sent > 0 ? (
          <GlassPanel flush>
            <dl className="grid grid-cols-2">
              <Figure label="Emails sent" value={sent} />
              {offer && booked !== null ? (
                <Figure label="Bookings" value={booked} line={`With ${offer.code}`} />
              ) : null}
            </dl>
          </GlassPanel>
        ) : null}

        <GlassPanel title="Audience and schedule">
          <KeyValueList className="*:text-sm [&_dt]:shrink-0 [&_dt]:text-muted-foreground">
            {DELIVERY.map(({ label, value }) => (
              <KeyValueRow key={label} label={label} value={value} />
            ))}
          </KeyValueList>
        </GlassPanel>

        <DraftSection title="Offer" problem={badOffer ? "Offer unavailable" : null}>
          <OfferPicker
            id={OFFER_ID}
            offers={offers}
            current={offer}
            value={offerId}
            onChange={(id) => void pick(id)}
            onCreate={() => router.push(`${OFFERS_PATH}/new`)}
            now={now}
            error={wrong?.with === "offer" ? wrong.error : null}
            stoppedBy={stopsAbout(stops, OFFER_ID)}
          />
          {offerProblem && comingUp ? <Notice tone="note">{offerProblem}</Notice> : null}
        </DraftSection>
      </GlassColumns>
    </>
  );
}
