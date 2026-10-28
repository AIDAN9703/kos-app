import Image from "next/image";
import { CalendarPlus, Info } from "lucide-react";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import { BackButton } from "@/shared/admin/components/BackButton";
import { GLASS_HERO_SIZES, GlassHero, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { buildIcs } from "@/shared/lib/calendar/ics";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import {
  answeredLine,
  canAnswer,
  canDeclineOnly,
  charterStatusLine,
  charterWhen,
  lateLine,
  whatHappened,
} from "../owner-charter-page";
import { BOAT_FALLBACK_IMAGE, tripLength, type ChipTone } from "../owner-presentation";
import type { LastPayout, PayoutWords } from "../payout-words";
import { AnswerButtons } from "./AnswerButtons";
import { LinkAnswerPanel } from "./LinkAnswerPanel";
import { ReportProblem } from "./ReportProblem";
import { ToneChip } from "./ToneChip";

/** The status line's color: the chip tones, as text. */
const TONE_TEXT: Record<ChipTone, string> = {
  success: "text-success",
  info: "text-foreground",
  warning: "text-warning",
  muted: "text-foreground",
  destructive: "text-destructive",
};

/**
 * One charter as its owner reads it (PORTALS 9.11): one component, two
 * frames. In the portal (`/owner/charters/[tripBoatId]`) it answers through
 * the portal door; on the answer link (`/o/[token]`, no login) through the
 * token. No guest contact and no guest price, ever (Luke #12): the view has
 * neither. Pay shows for the Owner role in the portal only.
 */
export function OwnerCharterPage({
  view: v,
  frame,
  payout,
  lastPayout,
  deciding = false,
  kosPhone,
}: {
  view: OwnerCharterView;
  frame: { kind: "portal" } | { kind: "link"; token: string };
  /** The payout word and its sentence (8.7), once it's booked. */
  payout?: PayoutWords | null;
  lastPayout?: LastPayout | null;
  /** KOS is settling the owner's share after a cancellation. */
  deciding?: boolean;
  kosPhone: string;
}) {
  const status = charterStatusLine(v, { deciding });
  const answering = canAnswer(v);
  const declineOnly = canDeclineOnly(v);
  const booked = v.stage === "RESERVED" || v.stage === "CONFIRMED" || v.stage === "COMPLETED";
  const day = formatBoatLocal(v.startsAt, v.timezone, "MMM d");
  const already = answeredLine(v);
  const lines = whatHappened(v, { lastPayout });
  const ics = buildIcs([
    {
      uid: `owner-${v.tripBoatId}@kosyachts.com`,
      start: v.startsAt,
      end: v.endsAt,
      summary: `${v.boatName} · ${v.tripRef}`,
      location: v.place ?? undefined,
      status: booked ? "CONFIRMED" : "TENTATIVE",
    },
  ]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <GlassHero
        labelledBy="charter-title"
        photo={
          <Image
            src={v.boatImage || BOAT_FALLBACK_IMAGE}
            alt=""
            fill
            priority
            sizes={GLASS_HERO_SIZES}
            className="object-cover"
          />
        }
      >
        <div className="flex flex-col gap-5 p-5 @4xl/hero:min-h-[220px] @4xl/hero:justify-between md:p-8">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              {frame.kind === "portal" ? <BackButton href="/owner/charters" /> : null}
              <h1
                id="charter-title"
                className="min-w-0 text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground md:text-3xl"
              >
                {charterWhen(v)}
              </h1>
            </div>
            <p className="text-[15px] text-foreground/85">
              {v.boatName} <span className="text-muted-foreground tabular-nums">· {v.tripRef}</span>
            </p>
          </div>
          <div className="flex justify-end">
            <Button asChild variant="glass" className="h-11 gap-2 border-0 px-5">
              <a
                href={`data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`}
                download={`${v.tripRef}.ics`}
              >
                <CalendarPlus aria-hidden />
                Add to calendar
              </a>
            </Button>
          </div>
        </div>
      </GlassHero>

      <GlassPanel>
        <div className="flex flex-col gap-3">
          {answering ? (
            // The one decision this page is for, asked plainly, with where it stands under it.
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                Can you do this charter?
              </h2>
              <p className={cn("text-sm font-medium", TONE_TEXT[status.tone])}>{status.text}</p>
            </div>
          ) : (
            <h2 className={cn("text-lg font-semibold tracking-tight", TONE_TEXT[status.tone])}>
              {status.text}
            </h2>
          )}
          {answering && v.answer.state === "LATE" ? (
            <p className="text-sm text-muted-foreground">{lateLine(v)}</p>
          ) : null}
          {answering && !booked ? (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              Not booked yet: the guest pays after you say yes.
            </p>
          ) : null}
          {!answering && already && frame.kind === "link" ? (
            <p className="text-sm text-muted-foreground">{already}</p>
          ) : null}
          {answering || declineOnly ? (
            frame.kind === "link" ? (
              <LinkAnswerPanel
                token={frame.token}
                boatName={v.boatName}
                dayLabel={day}
                textsOn={v.textsOn}
                declineOnly={declineOnly}
              />
            ) : (
              <AnswerButtons
                via={{ kind: "portal", tripBoatId: v.tripBoatId }}
                boatName={v.boatName}
                dayLabel={day}
                declineOnly={declineOnly}
              />
            )
          ) : null}
        </div>
      </GlassPanel>

      <GlassPanel title="The charter">
        <dl className="grid grid-cols-1 gap-x-6 text-sm sm:grid-cols-2">
          <Fact label="Boat">{v.boatName}</Fact>
          <Fact label="Length">{tripLength(v)}</Fact>
          <Fact label={v.place ? "Dock or pickup" : "Dock"}>{v.place ?? "KOS will confirm"}</Fact>
          <Fact label="Guests">{v.guestCount}</Fact>
          <Fact label="Occasion">{v.occasion ?? "Not given"}</Fact>
          <Fact label="Captain">
            {v.captainFirstName ? `Capt. ${v.captainFirstName}` : "Assigned once booked"}
          </Fact>
        </dl>
      </GlassPanel>

      {v.payCents !== null ? (
        <GlassPanel title="Your earnings">
          <p className="text-lg font-semibold text-foreground">
            {booked ? "You earn" : "You'd earn"}{" "}
            <span className="tabular-nums">{formatCentsAsWholeDollars(v.payCents)}</span>
          </p>
          <p className="-mt-2 text-sm text-muted-foreground">
            = {tripLength(v)} at your {formatCentsAsWholeDollars(v.payCents)} net
          </p>
          {payout ? (
            <div className="flex flex-col items-start gap-1">
              <ToneChip tone={payout.tone}>{payout.chip}</ToneChip>
              <p className="text-sm text-muted-foreground">{payout.sentence}</p>
            </div>
          ) : null}
        </GlassPanel>
      ) : null}

      {lines.length > 0 ? (
        <GlassPanel title="What happened">
          <ol className="flex flex-col">
            {lines.map((l) => (
              <li
                key={l.key}
                className="flex items-baseline justify-between gap-3 border-b border-glass-border py-2.5 text-sm last:border-b-0"
              >
                <span className="text-foreground">{l.text}</span>
                {l.at ? (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {formatBoatLocal(l.at, v.timezone, "MMM d, h:mm a")}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </GlassPanel>
      ) : null}

      <GlassPanel>
        <ReportProblem
          via={
            frame.kind === "portal"
              ? { kind: "portal", tripBoatId: v.tripBoatId }
              : { kind: "link", token: frame.token }
          }
          kosPhone={kosPhone}
        />
      </GlassPanel>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-glass-border py-2.5 last:border-b-0 sm:block sm:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground sm:mt-0.5 sm:text-left">{children}</dd>
    </div>
  );
}
