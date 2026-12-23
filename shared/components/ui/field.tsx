import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * One form field: the label over the control, then a hint or the error
 * under it. The portals' forms use it so labels, spacing and messages read
 * the same (docs/UI-GUIDE.md, Forms). The List your boat flow has its own
 * (`features/owner-listing/components/fields.tsx`). Pass `htmlFor` with the
 * control's id; for a group of buttons (pills, a stepper) leave it out and
 * the label is plain text. With `htmlFor`, the hint or error under the
 * control gets the id `${htmlFor}-message`, for the control's
 * aria-describedby.
 *
 *   <Field label="Email" htmlFor="email" optional error={errors.email}>
 *     <Input id="email" aria-invalid={!!errors.email} aria-describedby="email-message" … />
 *   </Field>
 */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  optional = false,
  required = false,
  aside,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** Adds a quiet "optional" after the label. */
  optional?: boolean;
  /** Adds a red star after the label. */
  required?: boolean;
  /** Right of the label, e.g. a small link. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const Tag = htmlFor ? "label" : "span";
  const messageId = htmlFor ? `${htmlFor}-message` : undefined;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <div className="flex min-h-5 items-center justify-between gap-2">
        <Tag htmlFor={htmlFor} className="text-meta font-medium text-foreground/85">
          {label}
          {required ? <span className="ml-0.5 text-destructive">*</span> : null}
          {optional ? (
            <span className="ml-1 font-normal text-muted-foreground">optional</span>
          ) : null}
        </Tag>
        {aside}
      </div>
      {children}
      {error ? (
        <p id={messageId} data-slot="field-message" className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p
          id={messageId}
          data-slot="field-message"
          className="text-xs leading-relaxed text-muted-foreground"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A titled group of fields inside a form or sheet, separated from the group
 * above by a hairline.
 */
export function FieldGroup({
  title,
  description,
  aside,
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-4 border-t border-border pt-5 first:border-t-0 first:pt-0",
        className
      )}
    >
      {title || aside ? (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title ? <h3 className="text-sm font-semibold text-foreground">{title}</h3> : null}
            {description ? (
              <p data-slot="field-message" className="mt-0.5 text-xs text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}
