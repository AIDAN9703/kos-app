import Image from "next/image";
import { CalendarPlus, Info, Phone } from "lucide-react";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import { GlassPanel } from "@/shared/admin/components/glass";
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
import { BOAT_FALLBACK_IMAGE, tripLength } from "../owner-presentation";
import type { LastPayout, PayoutWords } from "../payout-words";
import { AnswerButtons } from "./AnswerButtons";
import { LinkAnswerPanel } from "./LinkAnswerPanel";
import { ToneChip } from "./ToneChip";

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
      <header className="glass-panel flex flex-col overflow-hidden p-0">
        <div className="relative aspect-[16/7] w-full sm:aspect-[16/5]">
          <Image
            src={v.boatImage || BOAT_FALLBACK_IMAGE}
            alt=""
            fill
            priority
            sizes="(max-width: 768px) 100vw, 768px"
            className="object-cover"
          />
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3 p-5">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground tabular-nums">{v.tripRef}</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground text-balance">{charterWhen(v)}</h1>
          </div>
          <a
            href={`data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`}
            download={`${v.tripRef}.ics`}
            className="flex h-10 items-center gap-2 rounded-full border border-glass-border bg-glass-strong px-4 text-sm font-semibold text-foreground transition-[filter] hover:brightness-125"
          >
            <CalendarPlus aria-hidden className="size-4" />
            Add to calendar
          </a>
        </div>
      </header>

      <GlassPanel>
        <div className="flex flex-col gap-3">
          <h2
            className={cn(
              "text-lg font-semibold tracking-tight text-foreground",
              status.tone === "warning" && "text-warning",
              status.tone === "destructive" && "text-destructive",
              status.tone === "success" && "text-success"
            )}
          >
            {status.text}
          </h2>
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
          <Fact label="Captain">{v.captainFirstName ? `Capt. ${v.captainFirstName}` : "Assigned once booked"}</Fact>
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-foreground">Problem with this charter?</p>
          <a
            href={`tel:${kosPhone.replace(/[^\d+]/g, "")}`}
            className="flex h-10 items-center gap-2 rounded-full border border-glass-border bg-glass-strong px-4 text-sm font-semibold text-foreground transition-[filter] hover:brightness-125"
          >
            <Phone aria-hidden className="size-4" />
            Tell KOS · {kosPhone}
          </a>
        </div>
      </GlassPanel>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-glass-border py-2.5 sm:block sm:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground sm:mt-0.5 sm:text-left">{children}</dd>
    </div>
  );
}
