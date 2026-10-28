import type { ReactNode } from "react";
import { Field } from "@/shared/components/ui/field";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { cn } from "@/shared/lib/utils/general-utils";
import { inputToCents } from "./money-input";

export { centsToInput, inputToCents } from "./money-input";

/**
 * The small pieces the trip page's forms share: a dollar input and a money
 * row. Amounts in forms are typed as dollars and kept as cents everywhere
 * else.
 */

/** A dollar amount input. `value` is the typed text; see inputToCents. */
export function DollarField({
  label,
  value,
  onChange,
  hint,
  placeholder = "0.00",
  id,
  ariaLabel = "Amount",
  className,
}: {
  label?: string;
  value: string;
  onChange: (text: string) => void;
  hint?: ReactNode;
  placeholder?: string;
  id?: string;
  /** What a field without a label is, for screen readers. */
  ariaLabel?: string;
  className?: string;
}) {
  const invalid = value.trim() !== "" && inputToCents(value) === null;
  const error = invalid ? "Enter an amount like 1250 or 1250.50." : null;
  // With a label and an id, the Field's hint or error under the input describes it.
  const describedBy = label && id && (error || hint) ? `${id}-message` : undefined;
  const input = (
    <MoneyInput
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-invalid={invalid}
      aria-label={label ? undefined : ariaLabel}
      aria-describedby={describedBy}
    />
  );
  if (!label) {
    return (
      <div className={cn("space-y-1.5", className)}>
        {input}
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    );
  }
  return (
    <Field label={label} htmlFor={id} hint={hint} error={error} className={className}>
      {input}
    </Field>
  );
}

/** One line of a breakdown: label on the left, amount on the right. */
export function MoneyRow({
  label,
  value,
  muted,
  strong,
  tone,
  hint,
}: {
  label: ReactNode;
  value: ReactNode;
  muted?: boolean;
  strong?: boolean;
  tone?: "success" | "warning" | "destructive" | "info";
  hint?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt
        className={cn(
          "min-w-0",
          muted ? "text-muted-foreground" : "text-foreground",
          strong && "font-semibold"
        )}
      >
        <span className="block truncate">{label}</span>
        {hint ? (
          <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
        ) : null}
      </dt>
      <dd
        className={cn(
          "shrink-0 tabular-nums",
          muted && !tone && "text-muted-foreground",
          strong && "font-semibold",
          tone === "success" && "text-success",
          tone === "warning" && "text-warning",
          tone === "destructive" && "text-destructive",
          tone === "info" && "text-info"
        )}
      >
        {value}
      </dd>
    </div>
  );
}
