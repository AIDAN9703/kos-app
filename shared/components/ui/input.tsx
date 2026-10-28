import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The look every form control shares (inputs, text areas, select and
 * picker triggers): a soft fill, an outline you can see on any surface (the
 * theme's --field and --input), rounded-xl, and a gold ring on focus. A red
 * outline when aria-invalid. Size and padding are each control's own.
 * Only the controls in this folder use it (Textarea, SelectTrigger,
 * FieldButton); features use those components, never this string.
 */
export const fieldClass =
  "flex w-full min-w-0 rounded-xl border border-input bg-field px-3.5 text-base text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 hover:border-foreground/30 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20 aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          fieldClass,
          "h-10 py-1 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
