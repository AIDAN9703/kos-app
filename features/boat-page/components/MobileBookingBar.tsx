"use client";

import type { BoatBookingOptions } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/shared/components/ui/drawer";
import { formatCents } from "@/shared/money/cents";
import { BoatQuestionForm } from "./BoatQuestionForm";
import { BookingCard, useBooking } from "./BookingCard";

/**
 * Booking on a phone: a bar at the bottom of the screen with the all-in
 * "from" price and one button, which opens the booking card in a drawer (or,
 * for a boat that can't be booked online yet, the question form).
 */
export function MobileBookingBar({
  boatId,
  boatName,
  options,
}: {
  boatId: string;
  boatName: string;
  /** Null when the boat can't be booked online yet. */
  options: BoatBookingOptions | null;
}) {
  return options ? (
    <BookableBar options={options} boatName={boatName} />
  ) : (
    <Bar
      price="Ask us"
      note="Not bookable online yet"
      action="Ask a question"
      title="Ask about this boat"
      boatName={boatName}
    >
      <BoatQuestionForm boatId={boatId} boatName={boatName} />
    </Bar>
  );
}

/** The bar for a boat that can be booked: it keeps the guest's picks while the drawer is closed. */
function BookableBar({ options, boatName }: { options: BoatBookingOptions; boatName: string }) {
  const booking = useBooking(options);
  const from = Math.min(...options.rates.map((rate) => rate.allInCents));
  return (
    <Bar
      price={`From ${formatCents(from, { showZeroCents: false })}`}
      note="Service fee included"
      action={options.rates.every((rate) => rate.instant) ? "Reserve" : "Check dates"}
      title="Book your charter"
      boatName={boatName}
    >
      <BookingCard options={options} booking={booking} inDrawer />
    </Bar>
  );
}

function Bar({
  price,
  note,
  action,
  title,
  boatName,
  children,
}: {
  price: string;
  note: string;
  action: string;
  title: string;
  boatName: string;
  children: React.ReactNode;
}) {
  return (
    <Drawer shouldScaleBackground={false}>
      {/* Sticks to the bottom of the screen, and comes to rest above the footer. */}
      <div className="sticky bottom-0 z-40 border-t border-border bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-lg leading-6 font-semibold text-foreground">{price}</p>
            <p className="text-xs text-muted-foreground">{note}</p>
          </div>
          <DrawerTrigger asChild>
            <Button size="lg" className="shrink-0 px-7">
              {action}
            </Button>
          </DrawerTrigger>
        </div>
      </div>

      <DrawerContent className="flex max-h-[88dvh] flex-col gap-0 px-0 pb-[env(safe-area-inset-bottom)]">
        <DrawerHeader className="shrink-0 gap-0 border-b border-border px-5 pt-2 pb-4 text-left">
          <DrawerTitle className="text-lg leading-6 font-semibold text-foreground">
            {title}
          </DrawerTitle>
          <DrawerDescription className="text-sm text-muted-foreground">
            {boatName}
          </DrawerDescription>
        </DrawerHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-5 py-5">
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
