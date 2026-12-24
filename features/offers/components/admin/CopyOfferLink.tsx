"use client";

import { Button, type ButtonProps } from "@/shared/components/ui/button";
import { useCopy } from "@/shared/lib/hooks/use-copy";
import { offerPath } from "../../domain/offer-rules";

/**
 * Copies the offer's link: whoever opens it gets the code filled in when they book. In the list its
 * press stays its own: the row's would open the offer.
 */
export function CopyOfferLink({
  code,
  url,
  variant = "glass",
  size = "pill",
  className,
}: {
  code: string;
  /** Left out, it's the link on the site this page is on. */
  url?: string;
} & Pick<ButtonProps, "variant" | "size" | "className">) {
  const { copied, copy } = useCopy();
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        const link = url ?? `${window.location.origin}${offerPath(code)}`;
        void copy(link, {
          title: "Couldn't copy the link. Copy it from here:",
          description: link,
        });
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
      <span className="sr-only"> for {code}</span>
    </Button>
  );
}
