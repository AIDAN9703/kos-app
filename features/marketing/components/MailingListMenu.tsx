"use client";

import { useState } from "react";
import { useQueryStates } from "nuqs";
import { Download, Loader2, MoreHorizontal, UserCheck } from "lucide-react";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { exportHref } from "@/features/marketing/lib/contact-export";
import { contactSearchParams } from "@/features/marketing/searchParams";
import { saveList } from "./save-list";
import { checkingLabel, checkStoppedLine, contacts } from "./screen-words";
import { useUnsubscribeCheck } from "./use-unsubscribe-check";

/**
 * Mailing list's ⋯, at the toolbar's end: Export contacts (exactly what the
 * search, the pills and the list filter show; the server checks access and
 * logs it) and Sync unsubscribes. What they're doing, and what a sync found,
 * shows beside the button, since the menu closes on a click.
 */
export function MailingListMenu() {
  const { toast } = useToast();
  const [filters] = useQueryStates(contactSearchParams);
  const [saving, setSaving] = useState(false);
  const check = useUnsubscribeCheck();
  const checking = check.checking !== null;

  async function download() {
    setSaving(true);
    const result = await saveList(exportHref(filters));
    setSaving(false);
    toast(
      result.ok
        ? { title: `${contacts(result.contacts)} exported` }
        : { title: "Export failed", description: result.error, variant: "destructive" }
    );
  }

  const status = saving ? "Exporting…" : checking ? checkingLabel(check.checking!) : check.done;
  return (
    <>
      {check.stopped && !checking && !saving ? (
        <span role="status">
          <RetryPill onRetry={() => void check.run(check.stopped)}>
            {checkStoppedLine(check.stopped.checked, check.stopped.newly, check.stopped.error)}
          </RetryPill>
        </span>
      ) : status ? (
        <span role="status" className="text-[13px] text-muted-foreground">
          {status}
        </span>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="glass" size="icon" aria-label="Mailing list actions">
            {saving || checking ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={saving} onSelect={() => void download()}>
            <Download className="size-4" />
            Export contacts
          </DropdownMenuItem>
          <DropdownMenuItem disabled={checking} onSelect={() => void check.run(null)}>
            <UserCheck className="size-4" />
            Sync unsubscribes
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
