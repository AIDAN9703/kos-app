import * as React from "react";
import { ChevronDown, ChevronsUpDown, type LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";
import { fieldClass } from "./input";

export interface FieldButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** A leading icon: the date pickers' calendar (the one icon a field may carry). */
  icon?: LucideIcon;
  /** Nothing picked yet: the words show in the placeholder color. */
  empty?: boolean;
  /** The trailing chevron: "down" for a list, "updown" for a searchable one, false for none. */
  chevron?: "down" | "updown" | false;
  /** For the words' box, e.g. room for a clear button laid over the trigger. */
  valueClassName?: string;
}

/**
 * A picker's trigger (a day, a boat, an owner, a make): a button with the
 * look of every other field (fieldClass), so a picker reads as a form
 * control, not a button. Use it as a PopoverTrigger's child; like Input,
 * pass only width or placement classes. With an `id` (a Field's htmlFor),
 * the label names the button, so the picked value describes it instead:
 * screen readers hear "Received on, Wed, Oct 28".
 */
const FieldButton = React.forwardRef<HTMLButtonElement, FieldButtonProps>(
  (
    {
      icon: Icon,
      empty = false,
      chevron = "down",
      valueClassName,
      className,
      children,
      type = "button",
      id,
      "aria-describedby": describedBy,
      ...props
    },
    ref
  ) => {
    const Chevron = chevron === "updown" ? ChevronsUpDown : ChevronDown;
    const valueId = React.useId();
    return (
      <button
        ref={ref}
        type={type}
        id={id}
        aria-describedby={id ? [valueId, describedBy].filter(Boolean).join(" ") : describedBy}
        className={cn(fieldClass, "h-11 items-center gap-2 text-left", className)}
        {...props}
      >
        {Icon ? <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
        <span
          id={valueId}
          className={cn(
            "min-w-0 flex-1 truncate",
            empty && "text-muted-foreground/70",
            valueClassName
          )}
        >
          {children}
        </span>
        {chevron ? <Chevron className="size-4 shrink-0 opacity-60" aria-hidden /> : null}
      </button>
    );
  }
);
FieldButton.displayName = "FieldButton";

export { FieldButton };
