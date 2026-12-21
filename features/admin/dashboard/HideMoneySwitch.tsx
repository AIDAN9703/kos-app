"use client";

import { useId, useOptimistic, useTransition } from "react";
import { setHideMoneyAction } from "@/features/reports/dashboard.actions";
import { Switch } from "@/shared/components/ui/switch";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Hide money (PORTALS 9.1): a round glass pill at the end of the period
 * row, for someone who sees the money and is about to share their screen.
 * On, the Dashboard redraws with no amount at all, as Operations see it. It
 * holds on this browser (a cookie, no account setting) and on the Dashboard
 * only. The server decides what the page shows; this only asks.
 */
export function HideMoneySwitch({ hidden }: { hidden: boolean }) {
  const id = useId();
  const { toast } = useToast();
  const [on, setOn] = useOptimistic(hidden);
  const [pending, startTransition] = useTransition();

  // Never disabled while it saves: a disabled button drops keyboard focus to the page.
  // A press meanwhile is ignored instead, and the pill says it's busy.
  const change = (hide: boolean) => {
    if (pending) return;
    startTransition(async () => {
      setOn(hide);
      const result = await setHideMoneyAction({ hide });
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      }
    });
  };

  return (
    <label
      htmlFor={id}
      title="Hides every amount on the Dashboard, for sharing your screen"
      aria-busy={pending}
      className={cn(
        "glass-chip inline-flex h-10 shrink-0 cursor-pointer items-center gap-2.5 rounded-full px-4 text-sm font-medium text-foreground transition-opacity",
        pending && "cursor-wait opacity-70"
      )}
    >
      Hide money
      <Switch id={id} checked={on} onCheckedChange={change} />
    </label>
  );
}
