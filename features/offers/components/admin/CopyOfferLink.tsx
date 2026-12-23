"use client";

import { useEffect, useRef, useState } from "react";
import { Button, type ButtonProps } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { offerPath } from "../../domain/offer-rules";

/**
 * Copies the offer's link: whoever opens it gets the code filled in when they book. The button
 * says "Copied" for two seconds. A browser that won't copy gets the link to select by hand. In the
 * list its press stays its own: the row's would open the offer.
 */
export function CopyOfferLink({
  code,
  variant = "glass",
  size = "pill",
  className,
}: { code: string } & Pick<ButtonProps, "variant" | "size" | "className">) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    const link = `${window.location.origin}${offerPath(code)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Couldn't copy the link. Copy it from here:", description: link });
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        void copy();
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
      <span className="sr-only"> for {code}</span>
    </Button>
  );
}
