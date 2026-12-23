"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { CustomerOption } from "@/features/customers/customer.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import type { TypedGuest } from "../../trip-page.types";
import { findTypedGuestAction, searchCustomersAction } from "../../trip.actions";
import type { ComposerDraft } from "./composer-state";

type Customer = ComposerDraft["customer"];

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

/**
 * Who the typed email and phone already are, a moment after typing stops: the composer warns
 * before a duplicate. The server answers with whoever the save would put on the trip.
 */
function useTypedGuest(email: string, phone: string): TypedGuest | null {
  const [found, setFound] = useState<{ key: string; match: TypedGuest | null } | null>(null);
  const key = `${email} ${phone}`;
  useEffect(() => {
    if (!email && !phone) return;
    let live = true;
    const t = setTimeout(() => {
      void findTypedGuestAction({ email, phone }).then((r) => {
        if (live) setFound({ key, match: r.success ? r.data : null });
      });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [email, phone, key]);
  return found?.key === key ? found.match : null;
}

/**
 * The guest (PORTALS 9.4): someone on file (a broker: one of their own
 * clients), found by name, email or phone, or a new guest's name, email and
 * phone. When a new guest's email or phone is already on someone the viewer
 * may pick, it says so, with Use that person. A broker who types anyone
 * else's is refused when it saves ("Already a KOS guest"), and that shows
 * here. A lead's guest can't change here. The team's composer says whose
 * client someone on file is (their new trips go to that broker), and who is
 * only on the mailing list: they come last, and their first trip makes them a
 * guest.
 */
export function ComposerCustomer({
  customer,
  onChange,
  locked,
  ownClientsOnly,
  showBroker,
  error,
}: {
  customer: Customer;
  onChange: (c: Customer) => void;
  /** The lead's guest: it can't change here. */
  locked: boolean;
  /** The search finds only the viewer's own clients (a broker). */
  ownClientsOnly: boolean;
  /** The team's composer (the admin portal's): whose client someone on file is. */
  showBroker: boolean;
  /** Why the save refused this guest. */
  error: string | null;
}) {
  const [mode, setMode] = useState<"new" | "find">("new");
  const [text, setText] = useState("");
  const find = useCustomerSearch(mode === "find" && customer.kind === "new" ? text : "");
  const typedEmail =
    customer.kind === "new" && /\S+@\S+\.\S+/.test(customer.email) ? customer.email.trim() : "";
  const typedPhone =
    customer.kind === "new" && digits(customer.phone).length >= 7 ? customer.phone : "";
  const match = useTypedGuest(mode === "new" ? typedEmail : "", mode === "new" ? typedPhone : "");

  if (customer.kind === "known") {
    return (
      <GlassPanel
        title="Guest"
        aside={
          locked ? null : (
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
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
      >
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-foreground">{customer.name}</p>
          {/* One line from sm; a phone stacks them rather than cut the number off. */}
          <p className="flex min-w-0 flex-col gap-x-2 text-sm text-muted-foreground sm:flex-row">
            <span className="truncate">{customer.email ?? "No email"}</span>
            <span aria-hidden className="hidden sm:inline">
              ·
            </span>
            <span className="truncate">{customer.phone ?? "No phone"}</span>
          </p>
          {showBroker && customer.broker ? (
            <p className="mt-1 text-[13px] text-muted-foreground">
              Client of {customer.broker.name}
            </p>
          ) : null}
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
          size="pill-sm"
          onClick={() => setMode(mode === "new" ? "find" : "new")}
        >
          {mode === "find"
            ? "New guest"
            : ownClientsOnly
              ? "Pick a client"
              : "Pick someone on file"}
        </Button>
      }
    >
      {mode === "new" ? (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Field label="Name" htmlFor="guest-name" required>
              <Input
                id="guest-name"
                value={customer.name}
                autoComplete="off"
                onChange={(e) => onChange({ ...customer, name: e.target.value })}
              />
            </Field>
            <Field label="Email" htmlFor="guest-email">
              <Input
                id="guest-email"
                type="email"
                value={customer.email}
                autoComplete="off"
                onChange={(e) => onChange({ ...customer, email: e.target.value })}
              />
            </Field>
            <Field label="Phone" htmlFor="guest-phone">
              <Input
                id="guest-phone"
                type="tel"
                value={customer.phone}
                autoComplete="off"
                onChange={(e) => onChange({ ...customer, phone: e.target.value })}
              />
            </Field>
          </div>
          {match ? (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning-soft px-4 py-3 text-[13px] ring-1 ring-inset ring-warning/40">
              <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
              <span className="min-w-0 flex-[1_1_16rem]">
                This {match.by} is already on{" "}
                {match.guest.listOnly ? "the mailing list" : "a person"}:{" "}
                <b className="font-semibold">{match.guest.name}</b>
                {showBroker && match.guest.broker
                  ? `, a client of ${match.guest.broker.name}`
                  : null}
                .
              </span>
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                onClick={() => onChange({ kind: "known", ...match.guest })}
              >
                Use that person
              </Button>
            </div>
          ) : null}
          {error ? (
            <p
              role="alert"
              className="flex items-start gap-3 rounded-2xl bg-destructive-soft px-4 py-3 text-[13px] text-foreground ring-1 ring-inset ring-destructive/40"
            >
              <AlertTriangle className="mt-px size-4 shrink-0 text-destructive" aria-hidden />
              {error}
            </p>
          ) : null}
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <Field
            label={ownClientsOnly ? "Find one of your clients" : "Find someone on file"}
            htmlFor="guest-find"
            hint={find.searching ? "Searching…" : undefined}
          >
            <Input
              id="guest-find"
              value={text}
              autoFocus
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
              placeholder="Name, email or phone"
            />
          </Field>
          {text.trim().length >= 2 ? (
            <ul
              aria-label={ownClientsOnly ? "Your clients" : "People on file"}
              className="flex max-h-64 flex-col overflow-y-auto"
            >
              {find.results.map((c) => (
                <li key={c.id} className="border-b border-glass-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onChange({ kind: "known", ...c })}
                    className="flex w-full min-w-0 flex-col rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-glass-inset"
                  >
                    <span className="truncate text-sm font-semibold">{c.name}</span>
                    <span className="truncate text-[13px] text-muted-foreground">
                      {[c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone"}
                    </span>
                    {showBroker && c.broker ? (
                      <span className="truncate text-[13px] text-muted-foreground">
                        Client of {c.broker.name}
                      </span>
                    ) : null}
                    {c.listOnly ? (
                      <span className="truncate text-[13px] text-muted-foreground">
                        Mailing list
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
              {!find.searching && find.results.length === 0 ? (
                <li className="px-3 py-2 text-sm text-muted-foreground">
                  {ownClientsOnly ? "None of your clients match." : "No one on file matches."} Add
                  them as a new guest.
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      )}
    </GlassPanel>
  );
}
