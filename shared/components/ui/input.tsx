import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The look every form control shares (inputs, text areas, select and
 * picker triggers): the theme's --field fill, a #b0b0b0 outline (--input)
 * that darkens on hover, 12px corners, and an ink (gold in the admin)
 * outline on focus. A red outline when aria-invalid. Text is 16px at every
 * width, so iOS never zooms. Size and padding are each control's own.
 * Only the controls in this folder use it (Textarea, SelectTrigger,
 * FieldButton); features use those components, never this string.
 */
export const fieldClass =
  "flex w-full min-w-0 rounded-control border border-input bg-field px-4 text-body text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-foreground/60 focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring aria-invalid:border-destructive aria-invalid:ring-destructive disabled:cursor-not-allowed disabled:opacity-50";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldClass,
        "h-11 py-1 file:border-0 file:bg-transparent file:text-meta file:font-medium file:text-foreground",
        className
      )}
      {...props}
    />
  );
}

export { Input };
