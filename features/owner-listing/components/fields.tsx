"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

/** Label, optional hint, the control, and its error: every field in the flow. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  optional,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-semibold text-slate-800">
        {label}
        {optional ? <span className="ml-1.5 font-normal text-slate-400">Optional</span> : null}
      </label>
      {children}
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-sm leading-6 text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

/**
 * A big tappable radio option: an optional picture, a title, a line of
 * detail, and a check when picked.
 */
export function ChoiceCard({
  selected,
  onSelect,
  title,
  detail,
  name,
  art,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  detail?: string;
  name: string;
  /** A small picture shown before the title. */
  art?: ReactNode;
}) {
  return (
    <label
      className={cn(
        "relative flex cursor-pointer items-center gap-3 rounded-xl border bg-white py-3.5 pr-11 transition-[border-color,box-shadow,scale] duration-150 active:scale-[0.985] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40",
        art ? "pl-3" : "pl-4",
        selected ? "border-primary ring-1 ring-primary" : "border-gray-200 hover:border-gray-300"
      )}
    >
      <input type="radio" name={name} checked={selected} onChange={onSelect} className="sr-only" />
      {art}
      <span className="flex min-w-0 flex-col">
        <span className="text-[15px] leading-snug font-semibold text-primary">{title}</span>
        {detail ? <span className="mt-0.5 text-sm leading-6 text-slate-500">{detail}</span> : null}
      </span>
      {selected ? (
        <span className="absolute top-3.5 right-3.5 flex h-5 w-5 animate-in items-center justify-center rounded-full bg-primary text-white duration-200 zoom-in-50 motion-reduce:animate-none">
          <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
        </span>
      ) : null}
    </label>
  );
}

/** "42 / 60" under text inputs with a limit. */
export function Counter({ value, max, min }: { value: string; max: number; min?: number }) {
  const short = min !== undefined && value.trim().length < min;
  return (
    <span className={cn("text-xs tabular-nums", short ? "text-slate-400" : "text-slate-500")}>
      {value.trim().length}
      {min !== undefined && short ? ` of ${min} minimum` : ` / ${max}`}
    </span>
  );
}

/** Error for a field from a server action's fieldErrors. */
export function fieldError(errors: Record<string, string[]> | undefined, key: string) {
  return errors?.[key]?.[0];
}
