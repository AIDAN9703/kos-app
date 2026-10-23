import type { PublicBoat } from "@/features/boats/boat.types";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { formatCents } from "@/shared/money";
import { Fact } from "./detail-ui";

interface BookingDetailsProps {
  boat: PublicBoat;
}

/** "48 hours", or "2 days" for whole days. */
function noticeLabel(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

const DEFAULT_CANCELLATION = `Cancellations are handled case by case — we'll always work with you to find a solution (weather, safety concerns, and other unforeseen circumstances included).`;

export function BookingDetails({ boat }: BookingDetailsProps) {
  const facts: { label: string; value: string }[] = [];
  if (boat.minRentalHours) facts.push({ label: "Minimum trip", value: `${boat.minRentalHours} hours` });
  if (boat.advanceNoticeHours) facts.push({ label: "Book ahead", value: noticeLabel(boat.advanceNoticeHours) });
  facts.push({ label: "Payment", value: "Card or bank account" });
  if (boat.cleaningFeeCents) facts.push({ label: "Cleaning fee", value: formatCents(boat.cleaningFeeCents, { showZeroCents: false }) });
  if (boat.minimumCharterDays) facts.push({ label: "Min. charter length", value: `${boat.minimumCharterDays} days` });
  facts.push({ label: "Confirmation", value: boat.instantBook ? "Instant" : "We confirm, then you pay" });
  facts.push({ label: "Gratuity", value: "Not included" });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-x-10 sm:grid-cols-2">
        {facts.map((f) => (
          <Fact key={f.label} label={f.label} value={f.value} />
        ))}
      </div>

      <div className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-4">
        <h3 className="mb-1 text-sm font-semibold text-foreground">Cancellation policy</h3>
        <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/70">
          {boat.cancellationPolicy || DEFAULT_CANCELLATION}
        </p>
        <Link
          href={`/bookings/${boat.id}/inquiry`}
          className="mt-2.5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:text-primary/80"
        >
          <MessageCircle className="size-4" />
          Send a custom inquiry
        </Link>
      </div>
    </div>
  );
}
