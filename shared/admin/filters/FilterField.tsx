import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Field } from "@/shared/components/ui/field";

/**
 * A field inside <FilterPopover>: a Field (the forms' label over the
 * control), with the filter's small icon before the label.
 * Pass `className="sm:col-span-2"` for full-width fields (date ranges, etc).
 */
export function FilterField({
  icon: Icon,
  label,
  children,
  className,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Field
      label={
        <span className="inline-flex items-center gap-1.5">
          <Icon className="size-3.5 text-muted-foreground" aria-hidden />
          {label}
        </span>
      }
      className={className}
    >
      {children}
    </Field>
  );
}
