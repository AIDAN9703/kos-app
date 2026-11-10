"use client";

import * as React from "react";
import * as AvatarPrimitive from "@radix-ui/react-avatar";

import { cn } from "@/shared/lib/utils/general-utils";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "size-6",
  sm: "size-8",
  md: "size-10",
  lg: "size-12",
  xl: "size-16",
};

/** Initials grow with the circle: 12px up to 32px, 14px to 48px, 18px at 64px. */
const FALLBACK_TEXT: Record<AvatarSize, string> = {
  xs: "text-caption",
  sm: "text-caption",
  md: "text-meta",
  lg: "text-meta",
  xl: "text-lead",
};

const AvatarSizeContext = React.createContext<AvatarSize>("md");

/** A round photo, or initials on a grey fill. Pick a `size`; className is for layout only. */
function Avatar({
  className,
  size = "md",
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root> & { size?: AvatarSize }) {
  return (
    <AvatarSizeContext.Provider value={size}>
      <AvatarPrimitive.Root
        data-slot="avatar"
        data-size={size}
        className={cn(
          "relative flex shrink-0 overflow-hidden rounded-full",
          SIZE_CLASSES[size],
          className
        )}
        {...props}
      />
    </AvatarSizeContext.Provider>
  );
}

function AvatarImage({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn("aspect-square size-full object-cover", className)}
      {...props}
    />
  );
}

const FALLBACK_TONES = {
  /** Initials on the grey fill. */
  muted: "bg-muted",
  /** A mark (the KOS logo) on the page color, inside a hairline ring. */
  plain: "bg-background ring-1 ring-inset ring-border",
} as const;

/** What shows without a photo: initials, or a small mark with tone="plain". */
function AvatarFallback({
  className,
  tone = "muted",
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback> & {
  tone?: keyof typeof FALLBACK_TONES;
}) {
  const size = React.useContext(AvatarSizeContext);
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "flex size-full items-center justify-center rounded-full font-semibold text-foreground",
        FALLBACK_TONES[tone],
        FALLBACK_TEXT[size],
        className
      )}
      {...props}
    />
  );
}

export { Avatar, AvatarImage, AvatarFallback };
