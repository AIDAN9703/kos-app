import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";
import { fieldClass } from "./input";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldClass, "min-h-24 py-3 leading-6", className)}
      {...props}
    />
  );
}

export { Textarea };
