"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CaptainPicker } from "@/features/crew/components/CaptainPicker";
import { ClassifyRefundDialog } from "@/features/payments/components/staff/ClassifyRefundDialog";
import { CorrectPaymentDialog } from "@/features/payments/components/staff/CorrectPaymentDialog";
import { RecordPaymentDialog } from "@/features/payments/components/staff/RecordPaymentDialog";
import { RefundDialog } from "@/features/payments/components/staff/RefundDialog";
import type { RefundReason } from "@/shared/domain/values";
import { assignCaptainAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { AnswerForOwnerDialog } from "../AnswerForOwnerDialog";
import { dayWords } from "../shared/when-words";
import { CancelRefundDialog } from "./CancelRefundDialog";
import { LostDialog, MoveOrRefundDialog, PayLaterDialog } from "./close-dialogs";
import { CommissionDialog, CostsDialog, OwnerPayDialog, ScheduleDialog } from "./money-dialogs";
import { OfferBoatDialog } from "./OfferBoatDialog";
import { pageRights } from "./trip-page-rules";
import { useTripRunner } from "./TripRunner";

/**
 * The trip page's dialogs, one at a time, opened from wherever the page
 * reads the thing: the gold button, a money card line, a payment's ⋯, the
 * owner line or the header's ⋯. One host, so the header's "Answer for
 * Bayview" and the owner line's open the same dialog.
 */
export type TripDialog =
  | { kind: "owner-pay"; tripBoatId: string }
  | { kind: "costs" }
  | { kind: "schedule" }
  | { kind: "commission" }
  | { kind: "record-payment" }
  | { kind: "refund"; paymentId: string; amountCents?: number; reason?: RefundReason }
  | { kind: "correct"; paymentId: string }
  | { kind: "classify"; refundId: string }
  | { kind: "cancel-refund" }
  | { kind: "answer-for-owner"; tripBoatId: string }
  | { kind: "offer-boat"; tripBoatId: string }
  | { kind: "captain"; tripBoatId: string }
  | { kind: "move-or-refund" }
  | { kind: "lost" }
  | { kind: "pay-later" };

const DialogsContext = createContext<(dialog: TripDialog) => void>(() => {});

/** Opens one of the page's dialogs. */
export function useTripDialogs(): (dialog: TripDialog) => void {
  return useContext(DialogsContext);
}

export function TripDialogsProvider({ trip, children }: { trip: TripPageVM; children: ReactNode }) {
  const [dialog, setDialog] = useState<TripDialog | null>(null);
  const open = useCallback((d: TripDialog) => setDialog(d), []);
  const close = () => setDialog(null);

  return (
    <DialogsContext.Provider value={open}>
      {children}
      <OpenFromLink trip={trip} open={open} />
      {dialog ? <Host trip={trip} dialog={dialog} close={close} open={open} /> : null}
    </DialogsContext.Provider>
  );
}

/**
 * ?offer=<tripBoatId> (Needs you's and Trips' Offer another boat) opens that
 * dialog once, for a viewer who may change the boats, and leaves the
 * address clean.
 */
function OpenFromLink({ trip, open }: { trip: TripPageVM; open: (d: TripDialog) => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const offer = params.get("offer");
  const canSwap = pageRights(trip).editOpen;
  useEffect(() => {
    if (!offer) return;
    if (canSwap && trip.boats.some((b) => b.tripBoatId === offer && b.removedAt === null)) {
      open({ kind: "offer-boat", tripBoatId: offer });
    }
    router.replace(path, { scroll: false });
  }, [offer, canSwap, trip.boats, open, router, path]);
  return null;
}

function Host({
  trip,
  dialog,
  close,
  open,
}: {
  trip: TripPageVM;
  dialog: TripDialog;
  close: () => void;
  open: (d: TripDialog) => void;
}) {
  const run = useTripRunner();
  const boat = (id: string) => trip.boats.find((b) => b.tripBoatId === id);
  const payment = (id: string) => trip.payments.find((p) => p.id === id);

  switch (dialog.kind) {
    case "owner-pay": {
      const b = boat(dialog.tripBoatId);
      return b ? <OwnerPayDialog trip={trip} boat={b} onClose={close} /> : null;
    }
    case "costs":
      return <CostsDialog trip={trip} onClose={close} />;
    case "schedule":
      return <ScheduleDialog trip={trip} onClose={close} />;
    case "commission":
      return <CommissionDialog trip={trip} onClose={close} />;
    case "record-payment":
      return <RecordPaymentDialog trip={trip} open onOpenChange={(o) => !o && close()} />;
    case "refund": {
      const p = payment(dialog.paymentId);
      return p ? (
        <RefundDialog
          trip={trip}
          payment={p}
          amountCents={dialog.amountCents}
          reason={dialog.reason}
          onClose={close}
        />
      ) : null;
    }
    case "correct": {
      const p = payment(dialog.paymentId);
      return p ? <CorrectPaymentDialog trip={trip} payment={p} onClose={close} /> : null;
    }
    case "classify": {
      const r = trip.payments.flatMap((p) => p.refunds).find((x) => x.id === dialog.refundId);
      return r ? <ClassifyRefundDialog trip={trip} refund={r} onClose={close} /> : null;
    }
    case "cancel-refund":
      return <CancelRefundDialog trip={trip} onClose={close} />;
    case "answer-for-owner": {
      const b = boat(dialog.tripBoatId);
      if (!b) return null;
      return (
        <AnswerForOwnerDialog
          open
          onOpenChange={(o) => !o && close()}
          target={{
            tripId: trip.tripId,
            tripBoatId: b.tripBoatId,
            stage: trip.stage,
            ownerLabel: b.ownerLabel,
            fleet: b.ownerIsHouse,
            detail: `${trip.tripRef} · ${b.boatName} · ${dayWords(b.startsAt, trip.timezone, new Date())}`,
          }}
        />
      );
    }
    case "offer-boat": {
      const b = boat(dialog.tripBoatId);
      return b ? <OfferBoatDialog trip={trip} boat={b} onClose={close} /> : null;
    }
    case "captain": {
      const b = boat(dialog.tripBoatId);
      if (!b) return null;
      return (
        <CaptainPicker
          open
          onOpenChange={(o) => !o && close()}
          tripBoatId={b.tripBoatId}
          boatName={b.boatName}
          onPick={async (captainUserId) => {
            const r = await run((ack) =>
              assignCaptainAction(trip.tripId, {
                tripBoatId: b.tripBoatId,
                captainUserId,
                acknowledgeWarnings: ack,
              })
            );
            if (r.ok) close();
            return r.ok;
          }}
        />
      );
    }
    case "move-or-refund":
      return (
        <MoveOrRefundDialog
          trip={trip}
          onClose={close}
          onCancelAndRefund={() => open({ kind: "cancel-refund" })}
        />
      );
    case "lost":
      return <LostDialog trip={trip} onClose={close} />;
    case "pay-later":
      return <PayLaterDialog trip={trip} onClose={close} />;
  }
}
