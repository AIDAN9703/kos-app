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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import type { CaptainStatus, CrewStatus } from "@/database/types";
import { canPromoteToCaptain, canPromoteToCrew } from "@/features/profiles/promote-eligibility";
import { PromoteToCaptainModal } from "@/features/profiles/components/PromoteToCaptainModal";
import { PromoteToCrewModal } from "@/features/profiles/components/PromoteToCrewModal";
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
  canDelete: boolean;
  /** Your own account: no deactivate or delete. */
  isSelf: boolean;
  /** The password email, deactivate and delete (someone else's staff or broker login: a super admin's). */
  canChangeLogin: boolean;
  captainStatus: CaptainStatus | null;
  crewStatus: CrewStatus | null;
  /**
   * Opens the captain or crew profile on arrival (Add person, ?promote=); saving it
   * then sends their set-up email.
   */
  openPromote?: "captain" | "crew" | null;
}

type Confirming = "deactivate" | "delete" | null;

/**
 * The person's account actions: password email (none for a deactivated
 * login, which is sent none), promotions, deactivate, delete. Nothing when
 * none of them is this viewer's to do.
 */
export function UserActionsMenu({
  userId,
  name,
  signIn,
  deactivated,
  canDelete,
  isSelf,
  canChangeLogin,
  captainStatus,
  crewStatus,
  openPromote = null,
}: UserActionsMenuProps) {
  const router = useRouter();
  const { toast } = useToast();
  const canCaptain = canPromoteToCaptain(captainStatus);
  const canCrew = canPromoteToCrew(crewStatus);
  // Deactivate and delete: never your own account.
  const canEnd = canChangeLogin && !isSelf;
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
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

  if (!canChangeLogin && !canCaptain && !canCrew) return null;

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
          {canEnd ? (
            <>
              <DropdownMenuSeparator />
              {deactivated ? (
                <DropdownMenuItem
                  onSelect={() => void run(() => setUserDeactivated(userId, false))}
                  disabled={busy}
                >
                  <UserCheck className="size-4" />
                  Reactivate
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onSelect={() => setConfirming("deactivate")}
                  className="text-destructive"
                >
                  <UserX className="size-4" />
                  Deactivate
                </DropdownMenuItem>
              )}
              {canDelete ? (
                <DropdownMenuItem
                  onSelect={() => setConfirming("delete")}
                  className="text-destructive"
                >
                  <Trash2 className="size-4" />
                  Delete permanently
                </DropdownMenuItem>
              ) : null}
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => !open && !busy && setConfirming(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirming === "delete" ? `Delete ${name}?` : `Deactivate ${name}?`}
            </DialogTitle>
            <DialogDescription>
              {confirming === "delete"
                ? "Their account is removed for good. They have no trips or history, so nothing else is affected."
                : "They're signed out everywhere and can't sign in. Their trips and history stay, and you can reactivate them any time."}
            </DialogDescription>
          </DialogHeader>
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
                      () => deleteUser(userId),
                      () => router.replace("/admin/people")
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
