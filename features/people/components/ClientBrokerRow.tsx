"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Loader2, MoreHorizontal, Unlink } from "lucide-react";
import { setClientBrokerAction } from "@/features/customers/customers.actions";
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
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { clientBrokerWords } from "../domain/people";
import type { PersonPageVM } from "../people.types";
import { ReadOnlyRow } from "./PersonRows";

/**
 * A guest's Broker row (rule 13.3): "KOS", or "Client of <broker>". Admins
 * read it. A super admin (`can.moveClient`) has its ⋯: Move to another
 * broker (a dialog with the brokers who take clients now), and Unlink, red
 * and last, which asks first. Either way their trips and leads so far stay
 * where they are; only new ones follow.
 */
export function ClientBrokerRow({ person }: { person: PersonPageVM }) {
  const router = useRouter();
  const { toast } = useToast();
  const c = person.customer!;
  const broker = c.broker;
  const [open, setOpen] = useState<"move" | "unlink" | null>(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choices = person.brokerChoices.filter((b) => b.id !== broker?.id);
  const words = clientBrokerWords(broker);

  const close = () => {
    if (busy) return;
    setOpen(null);
    setError(null);
  };

  async function save(brokerId: string | null) {
    setBusy(true);
    setError(null);
    const result = await setClientBrokerAction(c.id, brokerId).catch(() => null);
    setBusy(false);
    if (!result?.success) {
      setError(result?.error ?? "Couldn't change their broker. Please try again.");
      return;
    }
    setOpen(null);
    toast({ title: result.message ?? "Saved" });
    router.refresh();
  }

  const menu = person.can.moveClient ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="glass" size="icon-round" aria-label="Broker actions">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem
          onSelect={() => {
            setTo("");
            setError(null);
            setOpen("move");
          }}
        >
          <ArrowRightLeft className="size-4" />
          {broker ? "Move to another broker…" : "Move to a broker…"}
        </DropdownMenuItem>
        {broker ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => {
                setError(null);
                setOpen("unlink");
              }}
            >
              <Unlink className="size-4" />
              Unlink
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  return (
    <>
      <ReadOnlyRow label="Broker" action={menu}>
        {words.value}
        {words.note ? (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{words.note}</p>
        ) : null}
      </ReadOnlyRow>

      <Dialog open={open === "move"} onOpenChange={(next) => !next && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {broker ? `Move ${c.name} to another broker` : `Move ${c.name} to a broker`}
            </DialogTitle>
            <DialogDescription>
              Their trips and leads so far don&apos;t move. New ones go to the broker you pick, who
              sees them as a client and earns on their trips.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Broker"
            htmlFor="client-broker"
            hint={choices.length === 0 ? "No other broker takes clients now." : undefined}
            error={error ?? undefined}
          >
            <Select value={to} onValueChange={setTo} disabled={busy || choices.length === 0}>
              <SelectTrigger
                id="client-broker"
                aria-describedby={
                  error || choices.length === 0 ? "client-broker-message" : undefined
                }
              >
                <SelectValue placeholder="Pick a broker" />
              </SelectTrigger>
              <SelectContent>
                {choices.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button variant="glass" size="pill" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button size="pill" disabled={busy || !to} onClick={() => void save(to)}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "unlink"} onOpenChange={(next) => !next && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Unlink {c.name} from {broker?.name}?
            </DialogTitle>
            <DialogDescription>
              They become KOS&apos;s guest. Their trips and leads so far don&apos;t move; new ones
              come to the team, and {broker?.name} no longer sees them as a client.
            </DialogDescription>
          </DialogHeader>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button variant="glass" size="pill" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="pill"
              disabled={busy}
              onClick={() => void save(null)}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              Unlink
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
