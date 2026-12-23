import type { ReactNode } from "react";

import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";

/**
 * Staff's Code box, in the trip composer and the price editor: a guest's discount code, apart from
 * Discount (money an admin takes off by hand). It's checked a moment after typing stops, for the
 * trip's own guest; `hint` says who it works for and what it takes off, `problem` why it doesn't.
 */
export function CodeField({
  id,
  value,
  onChange,
  hint,
  problem,
}: {
  id: string;
  value: string;
  onChange: (code: string) => void;
  hint: ReactNode;
  problem: string | null;
}) {
  return (
    // The answer comes after the typing: a screen reader says it when it lands.
    <div aria-live="polite" className="min-w-0">
      <Field label="Promo code" htmlFor={id} hint={hint} error={problem}>
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="None"
          maxLength={40}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={problem !== null}
          aria-describedby={`${id}-message`}
        />
      </Field>
    </div>
  );
}
