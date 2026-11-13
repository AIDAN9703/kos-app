"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { authClient } from "@/shared/lib/auth/auth-client";
import { useToast } from "@/shared/lib/hooks/use-toast";

/** Google row: connect it as a second way in, or disconnect it. */
export function GoogleConnection({
  googleAccountId,
  canDisconnect,
}: {
  /** The Google sign-in method's id, or null when Google isn't connected. */
  googleAccountId: string | null;
  canDisconnect: boolean;
}) {
  const connected = googleAccountId !== null;
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    const { error } = await authClient.linkSocial({
      provider: "google",
      callbackURL: "/profile/settings#security",
      // Better Auth adds ?error=<code>; the settings page says what went wrong.
      errorCallbackURL: "/profile/settings",
    });
    if (error) {
      setBusy(false);
      toast({
        title: "Couldn't connect Google",
        description: error.message,
        variant: "destructive",
      });
    }
    // Success leaves the page for Google and comes back here.
  };

  const disconnect = async () => {
    setBusy(true);
    if (!googleAccountId) return;
    const { error } = await authClient.unlinkAccount({ accountId: googleAccountId });
    setBusy(false);
    if (error) {
      // Removing a way to sign in needs a recent sign-in (Better Auth's fresh session).
      const stale = /fresh/i.test(`${error.code ?? ""} ${error.message ?? ""}`);
      toast({
        title: "Couldn't disconnect Google",
        description: stale
          ? "For your security, sign out and back in, then disconnect Google."
          : error.message,
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Google disconnected" });
    router.refresh();
  };

  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-4">
      <div className="flex items-start gap-3">
        <Image src="/icons/google.svg" alt="" width={18} height={18} className="mt-0.5 shrink-0" />
        <div>
          <p className="text-meta text-muted-foreground">Google</p>
          <p className="mt-0.5 text-body">
            {connected ? "Connected. You can sign in with Google." : "Not connected."}
          </p>
          {connected && !canDisconnect ? (
            <p className="mt-1 text-caption text-muted-foreground">
              Set a password before disconnecting, so you can still sign in.
            </p>
          ) : null}
        </div>
      </div>
      {busy ? (
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      ) : connected ? (
        canDisconnect ? (
          <Button type="button" variant="link" size="sm" onClick={disconnect}>
            Disconnect
          </Button>
        ) : null
      ) : (
        <Button type="button" variant="link" size="sm" onClick={connect}>
          Connect
        </Button>
      )}
    </div>
  );
}

/** Devices row: how many places this account is signed in, and a way to sign the others out. */
export function SignedInDevices({ count }: { count: number }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const others = Math.max(0, count - 1);

  const signOutOthers = async () => {
    setBusy(true);
    const { error } = await authClient.revokeOtherSessions();
    setBusy(false);
    if (error) {
      toast({
        title: "Couldn't sign out other devices",
        description: error.message,
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Signed out of other devices" });
    router.refresh();
  };

  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-4">
      <div>
        <p className="text-meta text-muted-foreground">Devices</p>
        <p className="mt-0.5 text-body">
          {others === 0
            ? "Signed in on this device only."
            : `Signed in here and on ${others} other device${others === 1 ? "" : "s"}.`}
        </p>
      </div>
      {others > 0 ? (
        busy ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <Button type="button" variant="link" size="sm" onClick={signOutOthers}>
            Sign out others
          </Button>
        )
      ) : null}
    </div>
  );
}

/**
 * The email row's "Unverified" tag and Verify. Verify opens the code step under the
 * row (VerifyEmailStep): an email is confirmed by a code typed here, signed
 * in, never by a link. Nothing is sent until the person asks for the code.
 * `startOpen`: arrived from an old "Confirm my email" link (?confirm=code).
 */
export function VerifyEmailButton({
  email,
  startOpen = false,
}: {
  email: string;
  startOpen?: boolean;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(startOpen);
  const stepRef = useRef<HTMLDivElement>(null);

  // Opened from the link: bring the step into view.
  useEffect(() => {
    if (startOpen) stepRef.current?.scrollIntoView({ block: "center" });
  }, [startOpen]);

  return (
    <>
      <Badge tone="warning">Unverified</Badge>
      {open ? null : (
        <Button type="button" variant="link" size="sm" onClick={() => setOpen(true)}>
          Verify
        </Button>
      )}
      {open ? (
        <div ref={stepRef} className="mt-2 basis-full">
          <VerifyEmailStep
            email={email}
            reason="confirm"
            onVerified={() => {
              setOpen(false);
              toast({ title: "Email confirmed" });
            }}
            onLater={() => setOpen(false)}
            laterLabel="Cancel"
          />
        </div>
      ) : null}
    </>
  );
}
