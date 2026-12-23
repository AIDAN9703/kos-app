"use client";

import { useEffect, useState } from "react";
import type { CustomerOption } from "@/features/customers/customer.types";
import { searchCustomersAction } from "@/features/trips/trip.actions";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import type { OfferGuest } from "../../offer.types";
import { messageId } from "./form-parts";

/** Fewer letters than this match half the guest list. */
const LEAST_LETTERS = 2;

type Search = { text: string; found: CustomerOption[] | "failed" };

/** Guests matching the text, a moment after typing stops. */
function useGuestSearch(typed: string): { found: Search["found"] | null; searching: boolean } {
  const text = typed.trim();
  const [last, setLast] = useState<Search | null>(null);
  useEffect(() => {
    if (text.length < LEAST_LETTERS) return;
    let live = true;
    const timer = setTimeout(() => {
      searchCustomersAction(text)
        .then((r) => (r.success ? r.data : ("failed" as const)))
        .catch(() => "failed" as const)
        .then((found) => {
          if (live) setLast({ text, found });
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text]);
  if (text.length < LEAST_LETTERS) return { found: null, searching: false };
  return last?.text === text
    ? { found: last.found, searching: false }
    : { found: null, searching: true };
}

const contact = (g: { email: string | null; phone?: string | null }) =>
  g.email ?? g.phone ?? "No email or phone";

/**
 * The guests a code is for: found by name, email or phone, added with one press, taken off with
 * another. A broker's client is listed and can't be added: no code works for them.
 */
export function GuestsPicker({
  id,
  picked,
  onChange,
  invalid,
}: {
  id: string;
  picked: OfferGuest[];
  onChange: (picked: OfferGuest[]) => void;
  invalid: boolean;
}) {
  const [text, setText] = useState("");
  const { found, searching } = useGuestSearch(text);
  const has = new Set(picked.map((g) => g.customerId));

  function add(c: CustomerOption) {
    onChange([...picked, { customerId: c.id, name: c.name, email: c.email }]);
    setText("");
    document.getElementById(id)?.focus();
  }

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Name, email or phone"
        aria-label="Find a guest to add"
        aria-invalid={invalid || undefined}
        aria-describedby={messageId(id)}
        autoComplete="off"
      />
      <p role="status" className="text-meta text-muted-foreground empty:hidden">
        {searching
          ? "Searching…"
          : found === "failed"
            ? "The search didn't work. Try again."
            : found?.length === 0
              ? "No guest matches."
              : null}
      </p>
      {found !== null && found !== "failed" && found.length > 0 ? (
        <ul
          aria-label="Guests found"
          className="flex max-h-72 flex-col divide-y divide-border overflow-y-auto rounded-card bg-muted px-4"
        >
          {found.map((c) => (
            <GuestRow key={c.id} name={c.name} line={contact(c)}>
              {has.has(c.id) ? (
                <span className="text-meta text-muted-foreground">Added</span>
              ) : c.broker ? (
                <span className="text-right text-meta text-muted-foreground">
                  A broker&apos;s client
                </span>
              ) : (
                <Button type="button" variant="glass" size="pill-sm" onClick={() => add(c)}>
                  Add<span className="sr-only"> {c.name}</span>
                </Button>
              )}
            </GuestRow>
          ))}
        </ul>
      ) : null}
      {picked.length > 0 ? (
        <ul
          aria-label="Guests who can use it"
          className="flex max-h-72 flex-col divide-y divide-border overflow-y-auto"
        >
          {picked.map((g) => (
            <GuestRow key={g.customerId} name={g.name} line={g.email ?? "No email"}>
              <Button
                type="button"
                variant="ghost"
                size="pill-sm"
                onClick={() => onChange(picked.filter((p) => p.customerId !== g.customerId))}
              >
                Take off<span className="sr-only"> {g.name}</span>
              </Button>
            </GuestRow>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function GuestRow({
  name,
  line,
  children,
}: {
  name: string;
  line: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-meta font-semibold">{name}</p>
        <p className="truncate text-meta text-muted-foreground">{line}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  );
}
