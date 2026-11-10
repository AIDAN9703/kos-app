import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Facts as label-left, value-right rows (the Boatsetter details panel): trip
 * facts, price lines, totals. A `dl`; each KeyValueRow is one `dt`/`dd` pair.
 */
function KeyValueList({ className, ...props }: ComponentProps<"dl">) {
  return (
    <dl data-slot="key-value-list" className={cn("flex flex-col gap-3", className)} {...props} />
  );
}

type KeyValueEmphasis = "value" | "plain" | "total";

const EMPHASIS: Record<KeyValueEmphasis, { row: string; value: string }> = {
  /** Facts: the value semibold. */
  value: { row: "", value: "font-semibold" },
  /** Price lines: both sides regular. */
  plain: { row: "", value: "" },
  /** A total: both sides 18px semibold. */
  total: { row: "text-lead font-semibold", value: "" },
};

/**
 * One row: the label (with an optional grey line under it) and the value,
 * right-aligned in tabular figures. className is for layout only.
 */
function KeyValueRow({
  label,
  value,
  sub,
  emphasis = "value",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  /** A grey line under the label ("Due Nov 5", a boat and its length). */
  sub?: ReactNode;
  emphasis?: KeyValueEmphasis;
  className?: string;
}) {
  const style = EMPHASIS[emphasis];
  return (
    <div
      data-slot="key-value-row"
      className={cn("flex items-baseline justify-between gap-4 text-body", style.row, className)}
    >
      <dt className="min-w-0">
        {label}
        {sub ? (
          <span className="block text-meta font-normal text-muted-foreground">{sub}</span>
        ) : null}
      </dt>
      <dd className={cn("text-right tabular-nums", style.value)}>{value}</dd>
    </div>
  );
}

export { KeyValueList, KeyValueRow, type KeyValueEmphasis };
