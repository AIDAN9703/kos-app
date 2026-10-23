import Link from "next/link";
import { GlassPanel } from "@/shared/admin/components/glass";
import type { InquiryRow } from "@/features/inquiries/inquiry.types";
import { InquiryStatusChip } from "@/features/inquiries/components/InquiryStatusChip";
import { teamTime } from "@/features/inquiries/components/inquiry-presentation";
import type { BoardRow } from "@/features/trips/board.types";
import { BoatTimes } from "@/features/trips/components/shared/BoatTimes";
import { Money } from "@/features/trips/components/shared/Money";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { TripRef } from "@/features/trips/components/shared/TripRef";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";

/** The customer's trips, each opening its trip page. */
export function CustomerTrips({ trips }: { trips: BoardRow[] }) {
  return (
    <GlassPanel title="Trips" aside={<span className="text-xs text-muted-foreground">{trips.length || null}</span>}>
      {trips.length === 0 ? (
        <p className="text-sm text-muted-foreground">No trips yet.</p>
      ) : (
        <ul className="-mx-2">
          {trips.map((t) => (
            <li key={t.tripId}>
              <Link
                href={`/admin/trips/${t.tripId}`}
                className="flex items-start justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <TripRef tripRef={t.tripRef} className="text-sm text-foreground" />
                    <StageBadge stage={t.stage} />
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {t.boats[0] ? (
                      <>
                        {t.boats[0].name}
                        {t.boats.length > 1 ? ` +${t.boats.length - 1}` : ""} ·{" "}
                        <BoatTimes startsAt={t.boats[0].startsAt} endsAt={t.boats[0].endsAt} timezone={t.timezone} showYear />
                      </>
                    ) : (
                      "No boat"
                    )}
                  </p>
                </div>
                <Money cents={t.totalCents > 0 ? t.totalCents : null} className="shrink-0 text-sm font-semibold" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </GlassPanel>
  );
}

/** The customer's inquiries, each opening its page. */
export function CustomerInquiries({ inquiries, now }: { inquiries: InquiryRow[]; now: Date }) {
  return (
    <GlassPanel title="Inquiries" aside={<span className="text-xs text-muted-foreground">{inquiries.length || null}</span>}>
      {inquiries.length === 0 ? (
        <p className="text-sm text-muted-foreground">No inquiries.</p>
      ) : (
        <ul className="-mx-2">
          {inquiries.map((i) => (
            <li key={i.id}>
              <Link
                href={`/admin/inquiries/${i.id}`}
                className="flex items-start justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
              >
                <div className="min-w-0">
                  <p className="line-clamp-1 text-sm text-foreground">{i.message ?? "No message"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {CHANNEL_LABELS[i.channel]} · {teamTime(i.createdAt, now)}
                  </p>
                </div>
                <InquiryStatusChip status={i.status} className="shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </GlassPanel>
  );
}
