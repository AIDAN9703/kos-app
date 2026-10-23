"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import {
  disableTwoFactorAction,
  regenerateBackupCodesAction,
  revealTotpUriAction,
} from "@/features/auth/two-factor.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { BackupCodes } from "./BackupCodes";
import { ConfirmChangeDialog } from "./ConfirmChangeDialog";
import { TotpQr } from "./TotpQr";

type Change = "reveal" | "regenerate" | "disable";

function Row({
  label,
  description,
  action,
}: {
  label: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

/**
 * Two-factor is on and this session is checked: show the QR code again (a
 * new phone), make new backup codes, or turn it off. Each change asks for a
 * fresh code when the last one is more than 15 minutes old.
 */
export function ManageTwoFactor({
  required,
  hasPassword,
}: {
  required: boolean;
  hasPassword: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Change | null>(null);
  const dialog = (change: Change) => ({
    open: open === change,
    onOpenChange: (next: boolean) => setOpen(next ? change : null),
    needsPassword: hasPassword,
  });

  return (
    <>
      <GlassPanel title="Two-factor is on" className="p-6">
        <div className="divide-y divide-border">
          <Row
            label="Authenticator app"
            description="Show the QR code again to add this account to a new phone."
            action={
              <Button
                variant="glass"
                size="sm"
                className="border-0"
                onClick={() => setOpen("reveal")}
              >
                Show QR code
              </Button>
            }
          />
          <Row
            label="Backup codes"
            description="One-time codes for when you don't have your phone. New ones replace the old."
            action={
              <Button
                variant="glass"
                size="sm"
                className="border-0"
                onClick={() => setOpen("regenerate")}
              >
                Make new codes
              </Button>
            }
          />
          <Row
            label="Turn off two-factor"
            description={
              required
                ? "Admins need it to use the admin, so you'd set it up again straight away."
                : "Sign-in goes back to your password, Google or email code alone."
            }
            action={
              <Button
                variant="glass"
                size="sm"
                className="border-0 text-destructive"
                onClick={() => setOpen("disable")}
              >
                Turn off
              </Button>
            }
          />
        </div>
      </GlassPanel>

      <ConfirmChangeDialog
        {...dialog("reveal")}
        title="Show the QR code"
        description="Scan it with the new phone's authenticator app. Your old phone keeps working too."
        actionLabel="Show QR code"
        run={revealTotpUriAction}
        renderResult={(data) => <TotpQr totpUri={data.totpUri} />}
      />
      <ConfirmChangeDialog
        {...dialog("regenerate")}
        title="Make new backup codes"
        description="Your current backup codes stop working as soon as the new ones are made."
        actionLabel="Make new codes"
        run={regenerateBackupCodesAction}
        renderResult={(data) => (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Save these now: you won&apos;t see them again.
            </p>
            <BackupCodes codes={data.backupCodes} />
          </div>
        )}
      />
      <ConfirmChangeDialog
        {...dialog("disable")}
        title="Turn off two-factor"
        description="Your authenticator app and backup codes stop working for KOS Yachts, and your other devices are signed out."
        actionLabel="Turn off"
        destructive
        run={disableTwoFactorAction}
        onDone={() => router.refresh()}
      />
    </>
  );
}
