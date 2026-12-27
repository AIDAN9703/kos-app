import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TripPageVM } from "@/features/trips/trip-page.types";

vi.mock("@/features/trips/components/trip-page/TripRunner", () => ({
  useTripRunner: () => vi.fn(),
}));
vi.mock("../../staff-payments.actions", () => ({ recordManualPaymentAction: vi.fn() }));
// The real one is drawn in a portal, which a string render leaves out.
vi.mock("@/shared/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Dialog: Part,
    DialogContent: Part,
    DialogDescription: Part,
    DialogFooter: Part,
    DialogHeader: Part,
    DialogTitle: Part,
  };
});

const { RecordPaymentDialog } = await import("./RecordPaymentDialog");

/** A booked trip with $1,040.00 left to pay; `clearingCents` is a bank payment on its way. */
const trip = (clearingCents: number, balanceCents = 104_000) =>
  ({
    tripId: "t1",
    source: "DIRECT",
    money: { balanceCents, clearingCents, requiredToReserveCents: 104_000, paidCents: 104_000 },
  }) as unknown as TripPageVM;

const words = (clearingCents: number, balanceCents?: number) =>
  renderToStaticMarkup(
    <RecordPaymentDialog trip={trip(clearingCents, balanceCents)} onOpenChange={() => {}} />
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

describe("Record a payment", () => {
  it("offers the balance as the amount when nothing is clearing", () => {
    const text = words(0);
    expect(text).toContain("The balance, $1,040.00");
    expect(text).toContain("Left to pay after this $1,040.00");
    expect(text).not.toContain("clearing");
  });

  it("says a bank payment is clearing, and offers no balance to take a second time", () => {
    const text = words(104_000);
    expect(text).toContain(
      "A bank payment of $1,040.00 is still clearing on this trip. Don't record the same money again."
    );
    expect(text).not.toContain("The balance,");
    expect(text).toContain("Left to pay after this and the bank payment $0.00");
  });

  it("counts the bank payment in what's left: more than the balance once it lands", () => {
    // KOS-1054 after the Zelle: $99.75 left, $2,599.75 clearing.
    const text = words(259_975, 9_975);
    expect(text).toContain("More than the balance, with the bank payment, by $2,500.00");
  });
});
