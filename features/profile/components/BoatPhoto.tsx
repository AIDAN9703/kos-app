"use client";

import Image from "next/image";
import { useState } from "react";
import { Sailboat } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

interface BoatPhotoProps {
  /** The boat's photo; none (or one that fails to load) leaves the grey tile. */
  src: string | null | undefined;
  alt: string;
  sizes: string;
  priority?: boolean;
  /** The box's size and corners (rounded-thumb, rounded-card): the photo fills it. */
  className?: string;
}

/**
 * A boat's photo on a neutral grey tile with a small boat glyph, so a trip
 * with no photo, or a photo that won't load, reads as a quiet placeholder,
 * never a coloured block or someone else's boat.
 */
export function BoatPhoto({ src, alt, sizes, priority, className }: BoatPhotoProps) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden bg-muted",
        className
      )}
    >
      <Sailboat aria-hidden className="size-6 text-muted-foreground" strokeWidth={1.75} />
      {src && !failed ? (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          priority={priority}
          onError={() => setFailed(true)}
          className="object-cover"
        />
      ) : null}
    </div>
  );
}
