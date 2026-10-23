import type { ReactNode } from "react";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { cn } from "@/shared/lib/utils/general-utils";
import { inputToCents } from "./money-input";

export { centsToInput, inputToCents } from "./money-input";

/**
 * The small pieces the trip page's panels and forms share: a fact (label
 * over value), a form section, a dollar input and a money row. Amounts in
 * forms are typed as dollars and kept as cents everywhere else.
 */

/** A label over a value, as the trip panels read. */
export function Fact({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 min-w-0 text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

export function Dash() {
  return <span className="text-muted-foreground/50">—</span>;
}

/** A titled block in a form, separated from the one above by a hairline. */
export function FormSection({
  title,
  aside,
  children,
}: {
  title?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 border-t border-glass-border pt-5 first:border-t-0 first:pt-0">
      {title || aside ? (
        <div className="flex items-center justify-between gap-3">
          {title ? <h3 className="text-sm font-semibold">{title}</h3> : <span />}
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A dollar amount input. `value` is the typed text; see inputToCents. */
export function DollarField({
  label,
  value,
  onChange,
  hint,
  placeholder = "0.00",
  id,
  className,
}: {
  label?: string;
  value: string;
  onChange: (text: string) => void;
  hint?: ReactNode;
  placeholder?: string;
  id?: string;
  className?: string;
}) {
  const invalid = value.trim() !== "" && inputToCents(value) === null;
  return (
    <div className={cn("space-y-1.5", className)}>
      {label ? <Label htmlFor={id}>{label}</Label> : null}
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
          $
        </span>
        <Input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-invalid={invalid}
          className={cn("h-10 pl-7 tabular-nums", invalid && "border-destructive")}
        />
      </div>
      {invalid ? (
        <p className="text-xs text-destructive">Enter an amount like 1250 or 1250.50.</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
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
        {hint ? <span className="block text-xs font-normal text-muted-foreground">{hint}</span> : null}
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

/** A labelled group of money rows, with a hairline above. */
export function MoneyGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="border-t border-glass-border pt-4 first:border-t-0 first:pt-0">
      {label ? (
        <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {label}
        </h3>
      ) : null}
      <dl className="space-y-1.5 text-sm">{children}</dl>
    </section>
  );
}

/** A quiet chip: neutral, no icon (admin chips are never gold). */
export function Chip({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "warning" | "destructive" | "success";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        tone === "neutral" && "bg-muted text-muted-foreground ring-border",
        tone === "warning" && "bg-warning/15 text-warning ring-warning/30",
        tone === "destructive" && "bg-destructive/15 text-destructive ring-destructive/30",
        tone === "success" && "bg-success/15 text-success ring-success/30",
        className
      )}
    >
      {children}
    </span>
  );
}
