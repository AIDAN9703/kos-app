"use client";

import { useEffect, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import type { CustomerOption } from "@/features/customers/customer.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { cn } from "@/shared/lib/utils/general-utils";
import { searchCustomersAction } from "../../trip.actions";
import type { ComposerDraft } from "./composer-state";

type Customer = ComposerDraft["customer"];

function ModePill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
        active ? "bg-foreground text-background" : "bg-foreground/10 text-foreground hover:bg-foreground/15"
      )}
    >
      {children}
    </button>
  );
}

/**
 * Who the trip is for: a customer already on file (found by name, email or
 * phone), or a new guest's details. A new guest whose email or phone is
 * already on file is matched to that customer when the trip is saved.
 * Converting an inquiry keeps the inquiry's customer.
 */
export function ComposerCustomer({
  customer,
  onChange,
  locked,
}: {
  customer: Customer;
  onChange: (c: Customer) => void;
  /** The inquiry's customer: it can't change here. */
  locked: boolean;
}) {
  const [mode, setMode] = useState<"new" | "existing">(customer.kind === "known" ? "existing" : "new");
  const [text, setText] = useState("");
  const [results, setResults] = useState<CustomerOption[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      setSearching(true);
      void searchCustomersAction(q).then((r) => {
        if (!live) return;
        setSearching(false);
        setResults(r.success ? r.data : []);
      });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text]);

  if (customer.kind === "known") {
    return (
      <GlassPanel title="Guest" className="gap-3">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-glass-inset px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{customer.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {[customer.email, customer.phone].filter(Boolean).join(" · ") || "No email or phone"}
            </p>
          </div>
          {locked ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0 rounded-full text-muted-foreground"
              aria-label="Pick someone else"
              onClick={() => {
                setText("");
                setResults([]);
                onChange({ kind: "new", name: "", email: "", phone: "" });
                setMode("existing");
              }}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel title="Guest" className="gap-4">
      <div className="flex gap-2">
        <ModePill active={mode === "new"} onClick={() => setMode("new")}>
          New guest
        </ModePill>
        <ModePill active={mode === "existing"} onClick={() => setMode("existing")}>
          On file
        </ModePill>
      </div>
      {mode === "new" ? (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input
              value={customer.name}
              onChange={(e) => onChange({ ...customer, name: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Email</Label>
            <Input
              type="email"
              value={customer.email}
              onChange={(e) => onChange({ ...customer, email: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Phone</Label>
            <Input
              value={customer.phone}
              onChange={(e) => onChange({ ...customer, phone: e.target.value })}
              placeholder="Optional"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Name, email or phone"
              className="h-10 rounded-full pl-9"
            />
            {searching ? (
              <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            ) : null}
          </div>
          {text.trim().length >= 2 ? (
            <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
              {results.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onChange({ kind: "known", ...c })}
                  className="flex w-full min-w-0 flex-col rounded-xl bg-glass-inset px-3 py-2 text-left transition-colors hover:bg-foreground/10"
                >
                  <span className="truncate text-sm font-medium">{c.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone"}
                  </span>
                </button>
              ))}
              {!searching && results.length === 0 ? (
                <p className="px-1 text-sm text-muted-foreground">
                  No one on file matches. Add them as a new guest.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </GlassPanel>
  );
}
