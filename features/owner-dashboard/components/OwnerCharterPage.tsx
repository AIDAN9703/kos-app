import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { CalendarPlus, Info } from "lucide-react";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import {
  GLASS_HERO_SIZES,
  GlassColumns,
  GlassHero,
  GlassPanel,
  RecordTitle,
} from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { buildIcs } from "@/shared/lib/calendar/ics";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import {
  answeredLine,
  canAnswer,
  canDeclineOnly,
  charterStatusLine,
  lateLine,
  whatHappened,
} from "../owner-charter-page";
import {
  BOAT_FALLBACK_IMAGE,
  ownerDay,
  tripLength,
  tripTimeRange,
  type ChipTone,
} from "../owner-presentation";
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

/** The dot before the status line. */
const TONE_DOT: Record<ChipTone, string> = {
  success: "bg-success",
  info: "bg-info",
  warning: "bg-warning",
  muted: "bg-muted-foreground",
  destructive: "bg-destructive",
};

/**
 * One charter as its owner reads it (PORTALS 9.11): one component, two
 * frames. In the portal (`/owner/charters/[tripBoatId]`) it answers through
 * the portal door; on the answer link (`/o/[token]`, no login) through the
 * token. A portal frame with `readOnly` (an admin's "Open as owner") shows
 * the answer buttons turned off and nothing to send KOS. The guest's name,
 * email and phone and the price KOS charged show in the portal, to Owners
 * and Managers alike (A2); the answer link shows the guest's first name and
 * points to the portal for the rest. Pay shows for the Owner role in the
 * portal only, in a rail beside the charter from xl.
 *
 * The header says when, on which boat, and where it stands (the status
 * line); under it the question when there's one to answer, the charter's
 * facts, the guest, and what happened, with "Problem with this charter?" at
 * its foot.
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
  frame: { kind: "portal"; readOnly?: boolean } | { kind: "link"; token: string };
  /** The payout word and its sentence (8.7), once it's booked. */
  payout?: PayoutWords | null;
  lastPayout?: LastPayout | null;
  /** KOS is settling the owner's share after a cancellation. */
  deciding?: boolean;
  kosPhone: string;
}) {
  const now = new Date();
  const status = charterStatusLine(v, { deciding, now });
  const answering = canAnswer(v);
  const declineOnly = canDeclineOnly(v);
  const booked = v.stage === "RESERVED" || v.stage === "CONFIRMED" || v.stage === "COMPLETED";
  const over = v.endsAt.getTime() < now.getTime();
  const day = formatBoatLocal(v.startsAt, v.timezone, "MMM d");
  const already = answeredLine(v);
  const lines = whatHappened(v, { lastPayout, now });
  // A captain row only while it says something: the name, or when one comes
  // (never on a charter that's over, cancelled or closed).
  const ended = v.stage === "CANCELLED" || v.stage === "LOST" || v.closed;
  const captain = v.captainFirstName
    ? `Capt. ${v.captainFirstName}`
    : over || ended
      ? null
      : !booked
        ? "Assigned once booked"
        : "KOS assigns one before the day";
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
  const via =
    frame.kind === "portal"
      ? ({ kind: "portal", tripBoatId: v.tripBoatId } as const)
      : ({ kind: "link", token: frame.token } as const);
  const readOnly = frame.kind === "portal" && frame.readOnly === true;

  const earnings =
    v.payCents !== null ? (
      <GlassPanel title="Your earnings">
        <div className="flex flex-col gap-0.5">
          {/* The panel's title says what it is; only a charter not booked yet needs "would". */}
          {booked ? null : <p className="text-[13px] text-muted-foreground">You&apos;d earn</p>}
          <p className="text-4xl leading-tight font-bold tracking-tight text-success tabular-nums">
            {formatCentsAsWholeDollars(v.payCents)}
          </p>
        </div>
        {payout ? (
          <div className="flex flex-col items-start gap-1.5 border-t border-glass-border pt-4">
            <ToneChip tone={payout.tone}>{payout.chip}</ToneChip>
            <p className="text-sm text-muted-foreground">{payout.sentence}</p>
          </div>
        ) : null}
      </GlassPanel>
    ) : null;

  return (
    <div className="flex flex-col gap-5">
      <GlassHero
        framed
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
        <div className="flex h-full flex-col justify-between gap-5 p-5">
          <RecordTitle
            id="charter-title"
            back={frame.kind === "portal" ? "/owner/charters" : undefined}
            above={
              <span className="font-semibold tracking-wide text-foreground/80 tabular-nums">
                {v.tripRef}
              </span>
            }
            title={ownerDay(v.startsAt, v.timezone, now)}
            meta={
              <>
                <p className="font-medium text-foreground">{v.boatName}</p>
                <p className="text-muted-foreground">
                  {tripTimeRange(v)} · {tripLength(v)}
                </p>
              </>
            }
          />
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p
                className={cn(
                  "flex items-center gap-2 text-[15px] font-semibold",
                  TONE_TEXT[status.tone]
                )}
              >
                <span aria-hidden className={cn("size-2 rounded-full", TONE_DOT[status.tone])} />
                {status.text}
              </p>
              {/* Into a calendar only while it's ahead. */}
              {!over && v.stage !== "CANCELLED" && v.stage !== "LOST" ? (
                <Button asChild variant="glass" size="pill">
                  <a
                    href={`data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`}
                    download={`${v.tripRef}.ics`}
                  >
                    <CalendarPlus aria-hidden />
                    Add to calendar
                  </a>
                </Button>
              ) : null}
            </div>
            {!answering && already && frame.kind === "link" ? (
              <p className="text-sm text-muted-foreground">{already}</p>
            ) : null}
          </div>
        </div>
      </GlassHero>

      {/* On a phone the pay comes first, right under the header: it's what an owner looks for. */}
      <GlassColumns side={earnings} sideLabel={earnings ? "Your earnings" : undefined} sideFirst>
        {answering || declineOnly ? (
          // The one decision this page is for, asked plainly.
          <GlassPanel
            title={declineOnly ? "Can you still do this charter?" : "Can you do this charter?"}
          >
            {answering && v.answer.state === "LATE" ? (
              <p className="text-sm text-muted-foreground">{lateLine(v)}</p>
            ) : null}
            {answering && !booked ? (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
                Not booked yet: the guest pays after you say yes.
              </p>
            ) : null}
            <div className="sm:max-w-md">
              {frame.kind === "link" ? (
                <LinkAnswerPanel
                  token={frame.token}
                  boatName={v.boatName}
                  dayLabel={day}
                  textsOn={v.textsOn}
                  declineOnly={declineOnly}
                />
              ) : (
                <AnswerButtons
                  via={via}
                  boatName={v.boatName}
                  dayLabel={day}
                  declineOnly={declineOnly}
                  readOnly={readOnly}
                />
              )}
            </div>
          </GlassPanel>
        ) : null}

        <GlassPanel title="The charter">
          <div className="@container">
            <dl className="grid grid-cols-1 gap-x-6 text-sm @md:grid-cols-2 @md:gap-y-4 @3xl:grid-cols-4">
              <Fact label={v.place ? "Dock or pickup" : "Dock"}>
                {v.place ?? "KOS will confirm"}
              </Fact>
              <Fact label="Guests">{v.guestCount}</Fact>
              {v.occasion ? <Fact label="Occasion">{v.occasion}</Fact> : null}
              {captain ? <Fact label="Captain">{captain}</Fact> : null}
            </dl>
          </div>
        </GlassPanel>

        <GlassPanel title="The guest">
          <div className="@container">
            <dl className="grid grid-cols-1 gap-x-6 text-sm @md:grid-cols-2 @md:gap-y-4 @3xl:grid-cols-4">
              <Fact label="Name">{v.guest.name || "Not given"}</Fact>
              {v.guest.email ? (
                <Fact label="Email">
                  <a
                    href={`mailto:${v.guest.email}`}
                    className="break-all underline-offset-4 hover:underline"
                  >
                    {v.guest.email}
                  </a>
                </Fact>
              ) : null}
              {v.guest.phone ? (
                <Fact label="Phone">
                  <a href={`tel:${v.guest.phone}`} className="underline-offset-4 hover:underline">
                    {formatPhoneNumberForDisplay(v.guest.phone)}
                  </a>
                </Fact>
              ) : null}
              {v.guestPriceCents !== null ? (
                <Fact label="Trip price">
                  <span className="tabular-nums">
                    {formatCentsAsWholeDollars(v.guestPriceCents)}
                  </span>
                </Fact>
              ) : null}
            </dl>
          </div>
          {frame.kind === "link" ? (
            <p className="text-sm text-muted-foreground">
              Their email and phone, and the trip price, are in the{" "}
              <Link
                href={`/owner/charters/${v.tripBoatId}`}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                owner portal
              </Link>
              .
            </p>
          ) : null}
        </GlassPanel>

        {lines.length > 0 ? (
          <GlassPanel title="What happened">
            <ol className="-my-1 flex flex-col">
              {lines.map((l) => (
                <li
                  key={l.key}
                  className="flex items-baseline justify-between gap-3 border-b border-glass-border py-2.5 text-sm last:border-b-0"
                >
                  <span className="text-foreground">{l.text}</span>
                  {l.at ? (
                    <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                      {formatBoatLocal(l.at, v.timezone, "MMM d, h:mm a")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
            <div className="border-t border-glass-border pt-4">
              <ReportProblem via={via} kosPhone={kosPhone} readOnly={readOnly} />
            </div>
          </GlassPanel>
        ) : (
          <GlassPanel>
            <ReportProblem via={via} kosPhone={kosPhone} readOnly={readOnly} />
          </GlassPanel>
        )}
      </GlassColumns>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-glass-border py-2.5 first:pt-0 last:border-b-0 last:pb-0 @md:block @md:border-b-0 @md:py-0">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground @md:mt-0.5 @md:text-left">
        {children}
      </dd>
    </div>
  );
}
