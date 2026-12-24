"use client";

import { Button } from "@/shared/components/ui/button";
import { useCopy } from "@/shared/lib/hooks/use-copy";

/** Copies an idea's caption or SMS. The button says "Copied" for two seconds. */
export function CopyButton({ text, what }: { text: string; what: "caption" | "SMS" }) {
  const { copied, copy } = useCopy();
  return (
    <Button
      type="button"
      variant="link"
      className="text-meta"
      onClick={() =>
        void copy(text, {
          title: "Nothing copied",
          description: "Select the text and copy it instead.",
        })
      }
    >
      <span aria-live="polite">{copied ? "Copied" : `Copy ${what}`}</span>
    </Button>
  );
}
