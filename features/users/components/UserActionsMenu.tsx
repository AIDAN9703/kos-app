"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Anchor,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Trash2,
  UserCheck,
  UserMinus,
  UserX,
  UsersRound,
} from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import type { CaptainStatus, CrewStatus } from "@/database/types";
import { deleteGuestAction } from "@/features/customers/customers.actions";
import type { PersonOpenTrip } from "@/features/people/people.types";
import { canPromoteToCaptain, canPromoteToCrew } from "@/features/profiles/promote-eligibility";
import { PromoteToCaptainModal } from "@/features/profiles/components/PromoteToCaptainModal";
import { PromoteToCrewModal } from "@/features/profiles/components/PromoteToCrewModal";
import { StopJobDialog } from "@/features/profiles/components/StopJobDialog";
import type { Job } from "@/features/profiles/end-job.validation";
import { stopJobLabel, type UpcomingJob } from "@/features/profiles/upcoming-jobs";
import type { SignInState } from "@/features/users/sign-in-state";
import {
  deleteUser,
  sendUserPasswordEmail,
  setUserDeactivated,
} from "@/features/users/user.actions";

/** The password email's item, by the email their login gets now (sign-in-state.ts). */
const PASSWORD_EMAIL_LABELS: Record<SignInState, string> = {
  never: "Send set-up email",
  "no-password": "Send a link to choose a password",
  password: "Send password reset email",
};

interface UserActionsMenuProps {
  userId: string;
  name: string;
  /** Whether they've signed in yet, and with a password: which password email they'd get. */
  signIn: SignInState;
  deactivated: boolean;
  /** The page's Delete (PersonPageVM can.delete): only when nothing keeps them. */
  canDelete: boolean;
  /** Why Delete isn't offered, when someone can lift it (PersonPageVM can.deleteBlockedBy). */
  deleteBlockedBy?: string | null;
  /**
   * Their guest record, when the page is theirs: Delete removes it and the
   * login together (deleteGuestAction). Null: the login alone, with its empty
   * broker record (deleteUser).
   */
  guestRecordId: string | null;
  /** A broker's open trips, which stay assigned to them: the Deactivate dialog lists them. */
  openTrips?: { trips: PersonOpenTrip[]; total: number } | null;
  /** Your own account: no deactivate or delete. */
  isSelf: boolean;
  /** The password email, deactivate and delete (someone else's staff or broker login: a super admin's). */
  canChangeLogin: boolean;
  /** Deactivate and Reactivate: canChangeLogin and user:ban (PersonPageVM can.deactivate). */
  canDeactivate: boolean;
  /** Make a captain, Make crew, Stop being a captain or crew (CREW_JOBS, PersonPageVM can.crewJobs). */
  canGiveJobs: boolean;
  captainStatus: CaptainStatus | null;
  crewStatus: CrewStatus | null;
  /** They hold the captain role: Stop being a captain shows, and Make a captain only once it's gone. */
  isCaptain: boolean;
  /** They hold the crew role: Stop being crew, the same way. */
  isCrew: boolean;
  /** The trips Stop being a captain / Stop being crew would take them off (PersonPageVM jobs). */
  jobs: { captain: UpcomingJob[] | null; crew: UpcomingJob[] | null };
  /**
   * Opens the captain or crew profile on arrival (Add person, ?promote=); saving it
   * then sends their set-up email.
   */
  openPromote?: "captain" | "crew" | null;
}

type Confirming = "deactivate" | "delete" | null;

/** How many open trips the Deactivate dialog names; the rest are counted. */
const OPEN_TRIPS_SHOWN = 8;

/**
 * The person's account actions: password email (none for a deactivated
 * login, which is sent none), Make a captain, Make crew and Reactivate, then
 * after a separator the red ones: Stop being a captain or crew, Deactivate,
 * and Delete last (or, when someone can lift what keeps them, why not).
 * Nothing when none of them is this viewer's to do.
 */
export function UserActionsMenu({
  userId,
  name,
  signIn,
  deactivated,
  canDelete,
  deleteBlockedBy = null,
  guestRecordId,
  openTrips = null,
  isSelf,
  canChangeLogin,
  canDeactivate,
  canGiveJobs,
  captainStatus,
  crewStatus,
  isCaptain,
  isCrew,
  jobs,
  openPromote = null,
}: UserActionsMenuProps) {
  const router = useRouter();
  const { toast } = useToast();
  const canCaptain = canGiveJobs && canPromoteToCaptain(captainStatus, isCaptain);
  const canCrew = canGiveJobs && canPromoteToCrew(crewStatus, isCrew);
  // Deactivate and delete: never your own account.
  const canEnd = canChangeLogin && !isSelf;
  const canBan = canEnd && canDeactivate;
  // Stopping a job is whoever gives them, their own included (the door: CREW_JOBS).
  const stopCaptain = canGiveJobs && isCaptain;
  const stopCrew = canGiveJobs && isCrew;
  const canStop = stopCaptain || stopCrew;
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  // The job keeps while the dialog closes, so its words don't change as it fades.
  const [stopping, setStopping] = useState<{ job: Job; open: boolean }>({
    job: "captain",
    open: false,
  });
  const [promoting, setPromoting] = useState<"captain" | "crew" | null>(() =>
    openPromote === "captain" && canCaptain
      ? "captain"
      : openPromote === "crew" && canCrew
        ? "crew"
        : null
  );

  /** Closes the profile; one opened from the link drops ?promote= so a refresh doesn't reopen it. */
  const stopPromoting = () => {
    setPromoting(null);
    if (openPromote) router.replace(window.location.pathname, { scroll: false });
  };

  if (!canChangeLogin && !canCaptain && !canCrew && !canStop) return null;
  const blockedBy = canEnd && !canDelete ? deleteBlockedBy : null;
  // The separator goes only between the plain items and the red ones.
  const hasPlain =
    (canChangeLogin && !deactivated) || canCaptain || canCrew || (canBan && deactivated);
  const hasRed = canStop || (canBan && !deactivated) || (canEnd && canDelete) || blockedBy !== null;

  const run = async (work: () => Promise<ActionResponse<null>>, after?: () => void) => {
    setBusy(true);
    const result = await work();
    setBusy(false);
    setConfirming(null);
    if (result.success) {
      toast({ title: result.message ?? "Done" });
      after?.();
    } else {
      toast({ title: "That didn't work", description: result.error, variant: "destructive" });
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* size-11: level with the header's other buttons. */}
          <Button
            variant="glass"
            size="icon-round"
            className="size-11"
            aria-label="Account actions"
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {canChangeLogin && !deactivated ? (
            <DropdownMenuItem
              onSelect={() => void run(() => sendUserPasswordEmail(userId))}
              disabled={busy}
            >
              <KeyRound className="size-4" />
              {PASSWORD_EMAIL_LABELS[signIn]}
            </DropdownMenuItem>
          ) : null}
          {canCaptain ? (
            <DropdownMenuItem onSelect={() => setPromoting("captain")}>
              <Anchor className="size-4" />
              {captainStatus === "PENDING" ? "Activate captain" : "Make a captain"}
            </DropdownMenuItem>
          ) : null}
          {canCrew ? (
            <DropdownMenuItem onSelect={() => setPromoting("crew")}>
              <UsersRound className="size-4" />
              Make crew
            </DropdownMenuItem>
          ) : null}
          {canBan && deactivated ? (
            <DropdownMenuItem
              onSelect={() => void run(() => setUserDeactivated(userId, false))}
              disabled={busy}
            >
              <UserCheck className="size-4" />
              Reactivate
            </DropdownMenuItem>
          ) : null}
          {hasPlain && hasRed ? <DropdownMenuSeparator /> : null}
          {stopCaptain ? (
            <DropdownMenuItem
              onSelect={() => setStopping({ job: "captain", open: true })}
              className="text-destructive"
            >
              <UserMinus className="size-4" />
              {stopJobLabel("captain")}
            </DropdownMenuItem>
          ) : null}
          {stopCrew ? (
            <DropdownMenuItem
              onSelect={() => setStopping({ job: "crew", open: true })}
              className="text-destructive"
            >
              <UserMinus className="size-4" />
              {stopJobLabel("crew")}
            </DropdownMenuItem>
          ) : null}
          {canBan && !deactivated ? (
            <DropdownMenuItem
              onSelect={() => setConfirming("deactivate")}
              className="text-destructive"
            >
              <UserX className="size-4" />
              Deactivate
            </DropdownMenuItem>
          ) : null}
          {canEnd && canDelete ? (
            <DropdownMenuItem onSelect={() => setConfirming("delete")} className="text-destructive">
              <Trash2 className="size-4" />
              Delete permanently
            </DropdownMenuItem>
          ) : null}
          {blockedBy ? (
            <DropdownMenuLabel className="px-2.5 py-2 text-[13px] leading-5 font-normal text-muted-foreground">
              {blockedBy}
            </DropdownMenuLabel>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => !open && !busy && setConfirming(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirming === "delete" ? `Delete ${name}?` : `Deactivate ${name}?`}
            </DialogTitle>
            <DialogDescription>
              {confirming === "delete"
                ? guestRecordId
                  ? "Their guest record and login are removed for good, and they're signed out everywhere. They have no trips, leads or messages, so nothing else changes."
                  : "Their login is removed for good, and they're signed out everywhere. They have no trips or history, so nothing else changes."
                : "They're signed out everywhere and can't sign in. Their trips and history stay, and you can reactivate them any time."}
            </DialogDescription>
          </DialogHeader>
          {confirming === "deactivate" && openTrips && openTrips.trips.length > 0 ? (
            <div className="text-sm">
              <p className="text-muted-foreground">
                {openTrips.total === 1
                  ? "This open trip stays assigned to them. Reassign it from the trip if someone else should take it."
                  : `These ${openTrips.total} open trips stay assigned to them. Reassign them from each trip if someone else should take them.`}
              </p>
              <ul className="mt-3 divide-y divide-glass-border border-y border-glass-border">
                {openTrips.trips.slice(0, OPEN_TRIPS_SHOWN).map((t) => (
                  <li key={t.tripId} className="flex items-baseline gap-3 py-2.5">
                    <span className="shrink-0 font-semibold text-foreground">{t.tripRef}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      {t.customerName}
                    </span>
                    {t.day ? (
                      <span className="shrink-0 tabular-nums text-muted-foreground">{t.day}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {openTrips.total > Math.min(openTrips.trips.length, OPEN_TRIPS_SHOWN) ? (
                <p className="mt-1 text-muted-foreground">
                  And {openTrips.total - Math.min(openTrips.trips.length, OPEN_TRIPS_SHOWN)} more.
                </p>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="glass" size="pill" onClick={() => setConfirming(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="pill"
              disabled={busy}
              onClick={() =>
                confirming === "delete"
                  ? void run(
                      () => (guestRecordId ? deleteGuestAction(guestRecordId) : deleteUser(userId)),
                      () => router.replace("/admin/directory")
                    )
                  : void run(() => setUserDeactivated(userId, true))
              }
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {confirming === "delete" ? "Delete" : "Deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <StopJobDialog
        userId={userId}
        name={name}
        job={stopping.job}
        jobs={jobs[stopping.job] ?? []}
        open={stopping.open}
        onOpenChange={(open) => setStopping((s) => ({ ...s, open }))}
      />

      <PromoteToCaptainModal
        userId={promoting === "captain" ? userId : null}
        displayName={name}
        open={promoting === "captain"}
        onOpenChange={(open) => !open && stopPromoting()}
        setUpEmail={openPromote === "captain"}
      />
      <PromoteToCrewModal
        userId={promoting === "crew" ? userId : null}
        displayName={name}
        open={promoting === "crew"}
        onOpenChange={(open) => !open && stopPromoting()}
        setUpEmail={openPromote === "crew"}
      />
    </>
  );
}
