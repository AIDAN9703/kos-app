"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

interface BoatPhotoProps {
  /** The boat's photo; none (or one that fails to load) leaves the navy crest. */
  src: string | null | undefined;
  alt: string;
  sizes: string;
  priority?: boolean;
  /** The box's size and corners: the photo fills it. */
  className?: string;
}

/**
 * A boat's photo on a navy box with the white crest, so a trip with no photo,
 * or a photo that won't load, still looks like KOS Yachts and never like a
 * grey gap or someone else's boat.
 */
export function BoatPhoto({ src, alt, sizes, priority, className }: BoatPhotoProps) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn("relative overflow-hidden bg-primary", className)}>
      <Image
        src="/icons/transparent-white-newer-logo.png"
        alt=""
        aria-hidden
        width={160}
        height={160}
        className="pointer-events-none absolute left-1/2 top-1/2 h-auto w-[36%] max-w-40 -translate-x-1/2 -translate-y-1/2 opacity-[0.14]"
      />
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
