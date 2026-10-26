"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Search } from "lucide-react";
import type { CustomerOption } from "@/features/customers/customer.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { searchCustomersAction } from "../../trip.actions";
import type { ComposerDraft } from "./composer-state";

type Customer = ComposerDraft["customer"];

const PILL = "h-11 rounded-full border-glass-border bg-glass-inset px-4";

/** People on file for the text, a moment after typing stops; nothing under 2 characters. */
function useCustomerSearch(text: string): { results: CustomerOption[]; searching: boolean } {
  const [found, setFound] = useState<{ text: string; results: CustomerOption[] } | null>(null);
  const q = text.trim();
  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      void searchCustomersAction(q).then((r) => {
        if (live) setFound({ text: q, results: r.success ? r.data : [] });
      });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  if (q.length < 2) return { results: [], searching: false };
  return { results: found?.text === q ? found.results : [], searching: found?.text !== q };
}

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** A person on file with exactly this email or phone: the composer warns before a duplicate. */
function sameContact(c: CustomerOption, email: string, phone: string): "email" | "phone" | null {
  if (email && c.email && c.email.toLowerCase() === email.toLowerCase()) return "email";
  const p = digits(phone);
  if (p.length >= 7 && digits(c.phone).endsWith(p.slice(-10))) return "phone";
  return null;
}

/**
 * The guest (PORTALS 9.4): someone on file, found by name, email or phone,
 * or a new guest's name, email and phone. When a new guest's email or phone
 * is already on someone, it says so, with Use that person. A lead's guest
 * can't change here.
 */
export function ComposerCustomer({
  customer,
  onChange,
  locked,
}: {
  customer: Customer;
  onChange: (c: Customer) => void;
  /** The lead's guest: it can't change here. */
  locked: boolean;
}) {
  const [mode, setMode] = useState<"new" | "find">("new");
  const [text, setText] = useState("");
  const find = useCustomerSearch(mode === "find" && customer.kind === "new" ? text : "");
  const typedEmail = customer.kind === "new" && /\S+@\S+\.\S+/.test(customer.email) ? customer.email.trim() : "";
  const typedPhone = customer.kind === "new" && digits(customer.phone).length >= 7 ? customer.phone : "";
  const dupe = useCustomerSearch(mode === "new" ? typedEmail || typedPhone : "");
  const match = dupe.results
    .map((c) => ({ c, by: sameContact(c, typedEmail, typedPhone) }))
    .find((m) => m.by !== null);

  if (customer.kind === "known") {
    return (
      <GlassPanel
        title="Guest"
        aside={
          locked ? null : (
            <Button
              type="button"
              variant="glass"
              className="h-9 rounded-full border-0 px-4 text-[13px] font-semibold"
              onClick={() => {
                setText("");
                setMode("find");
                onChange({ kind: "new", name: "", email: "", phone: "" });
              }}
            >
              Pick someone else
            </Button>
          )
        }
        className="gap-4 p-5 md:p-6"
      >
        <div className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-2xl bg-glass-inset px-4 py-3 sm:grid-cols-3">
          <p className="truncate font-semibold">{customer.name}</p>
          <p className="truncate text-sm text-muted-foreground">{customer.email ?? "No email"}</p>
          <p className="truncate text-sm text-muted-foreground">{customer.phone ?? "No phone"}</p>
        </div>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel
      title="Guest"
      aside={
        <Button
          type="button"
          variant="glass"
          className="h-9 rounded-full border-0 px-4 text-[13px] font-semibold"
          onClick={() => setMode(mode === "new" ? "find" : "new")}
        >
          {mode === "new" ? "Pick someone on file" : "New guest"}
        </Button>
      }
      className="gap-4 p-5 md:p-6"
    >
      {mode === "new" ? (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="guest-name" className="px-2 text-xs text-muted-foreground">
                Name
              </Label>
              <Input
                id="guest-name"
                value={customer.name}
                autoComplete="off"
                onChange={(e) => onChange({ ...customer, name: e.target.value })}
                className={PILL}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="guest-email" className="px-2 text-xs text-muted-foreground">
                Email
              </Label>
              <Input
                id="guest-email"
                type="email"
                value={customer.email}
                autoComplete="off"
                onChange={(e) => onChange({ ...customer, email: e.target.value })}
                className={PILL}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="guest-phone" className="px-2 text-xs text-muted-foreground">
                Phone
              </Label>
              <Input
                id="guest-phone"
                type="tel"
                value={customer.phone}
                autoComplete="off"
                onChange={(e) => onChange({ ...customer, phone: e.target.value })}
                className={PILL}
              />
            </div>
          </div>
          {match ? (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning-soft px-4 py-3 text-[13px] ring-1 ring-inset ring-warning/40">
              <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
              <span className="min-w-0 flex-[1_1_16rem]">
                This {match.by} is already on a person: <b className="font-semibold">{match.c.name}</b>.
              </span>
              <Button
                type="button"
                variant="glass"
                className="h-9 rounded-full border-0 px-4 text-[13px] font-semibold"
                onClick={() => onChange({ kind: "known", ...match.c })}
              >
                Use that person
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={text}
              autoFocus
              onChange={(e) => setText(e.target.value)}
              placeholder="Name, email or phone"
              className={`${PILL} pl-10`}
            />
            {find.searching ? (
              <Loader2 className="absolute right-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            ) : null}
          </div>
          {text.trim().length >= 2 ? (
            <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
              {find.results.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onChange({ kind: "known", ...c })}
                  className="flex w-full min-w-0 flex-col rounded-2xl bg-glass-inset px-4 py-2.5 text-left transition-colors hover:bg-glass-strong"
                >
                  <span className="truncate text-sm font-semibold">{c.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone"}
                  </span>
                </button>
              ))}
              {!find.searching && find.results.length === 0 ? (
                <p className="px-2 text-sm text-muted-foreground">No one on file matches. Add them as a new guest.</p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </GlassPanel>
  );
}
