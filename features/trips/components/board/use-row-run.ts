"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/shared/lib/hooks/use-toast";

type RowResult = { success: boolean; message?: string; error?: string };

/**
 * Claim and Assign from a Trips row (the Leads table and the trips table):
 * one at a time, a toast either way, then the list refreshes. `busy` is the
 * row's key while its action runs.
 */
export function useRowRun(): {
  busy: string | null;
  run: (key: string, action: () => Promise<RowResult>) => Promise<void>;
} {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<RowResult>) {
    setBusy(key);
    try {
      const result = await action();
      if (result.success) {
        toast({ title: result.message ?? "Saved" });
        router.refresh();
      } else {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      }
    } finally {
      setBusy(null);
    }
  }

  return { busy, run };
}
