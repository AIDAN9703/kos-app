"use client";

import { useState } from "react";

import { Button } from "@/shared/components/ui/button";

/** The codes as a text file, so they can go straight into a password manager or a drawer. */
function asText(codes: readonly string[]): string {
  return [
    "KOS Yachts backup codes",
    "",
    "Each code signs you in once if you don't have your authenticator app.",
    "",
    ...codes,
    "",
  ].join("\n");
}

/** Backup codes in a grid, with copy and download. Shown once: they can't be looked up later. */
export function BackupCodes({ codes }: { codes: readonly string[] }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: download still works */
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([asText(codes)], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "kos-yachts-backup-codes.txt";
    link.style.display = "none";
    // In the page, and the address kept a moment: Safari and some Firefox builds drop it otherwise.
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-3">
      <ul className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-2xl bg-muted px-5 py-4 font-mono text-sm tracking-wide text-foreground">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="glass" size="sm" className="border-0" onClick={copy}>
          {copied ? "Copied" : "Copy codes"}
        </Button>
        <Button type="button" variant="glass" size="sm" className="border-0" onClick={download}>
          Download
        </Button>
      </div>
    </div>
  );
}
