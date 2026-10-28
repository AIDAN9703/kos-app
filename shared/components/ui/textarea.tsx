import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";
import { fieldClass } from "./input";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(fieldClass, "min-h-24 py-2.5 leading-relaxed", className)}
        ref={ref}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";

export { Textarea };
