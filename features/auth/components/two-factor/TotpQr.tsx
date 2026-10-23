"use client";

import { useMemo, useState } from "react";

import { Button } from "@/shared/components/ui/button";
import { encodeQr, qrPath } from "./qr-code";

const QUIET_ZONE = 4;

/** The base32 secret from an otpauth:// link, in groups of four for typing. */
function setupKeyOf(totpUri: string): string | null {
  try {
    const secret = new URL(totpUri).searchParams.get("secret");
    return secret ? (secret.match(/.{1,4}/g) ?? [secret]).join(" ") : null;
  } catch {
    return null;
  }
}

/**
 * The authenticator setup link as a QR code, drawn here (the secret never
 * goes to a QR service), with the key to type in when the camera won't do.
 * Always dark on white, whatever the theme, so every app's scanner reads it.
 */
export function TotpQr({ totpUri }: { totpUri: string }) {
  const qr = useMemo(() => encodeQr(totpUri, "M"), [totpUri]);
  const box = qr.size + QUIET_ZONE * 2;
  const setupKey = setupKeyOf(totpUri);
  const [copied, setCopied] = useState(false);

  const copyKey = async () => {
    if (!setupKey) return;
    try {
      await navigator.clipboard.writeText(setupKey.replaceAll(" ", ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the key is on screen to type */
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <div className="shrink-0 rounded-2xl bg-white p-2 shadow-sm">
        <svg
          role="img"
          aria-label="QR code for your authenticator app"
          viewBox={`0 0 ${box} ${box}`}
          className="h-48 w-48"
          shapeRendering="crispEdges"
        >
          <rect width={box} height={box} fill="#fff" />
          <path d={qrPath(qr, QUIET_ZONE)} fill="#000" />
        </svg>
      </div>
      {setupKey ? (
        <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
          <p className="text-sm text-muted-foreground">
            Can&apos;t scan it? Add the account by hand with this key:
          </p>
          <p className="break-all rounded-xl bg-muted px-3 py-2 font-mono text-sm tracking-wide text-foreground">
            {setupKey}
          </p>
          <Button type="button" variant="glass" size="sm" className="border-0" onClick={copyKey}>
            {copied ? "Copied" : "Copy key"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
