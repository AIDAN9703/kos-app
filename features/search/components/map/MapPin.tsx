"use client";

import Image from "next/image";
import Link from "next/link";
import { AdvancedMarker, AdvancedMarkerAnchorPoint, InfoWindow } from "@vis.gl/react-google-maps";

import type { BoatLocation } from "@/features/boats/boat.types";
import { cn } from "@/shared/lib/utils/general-utils";

/** One spot on the map: a boat, or the boats that share a dock. */
export interface Pin {
  key: string;
  lat: number;
  lng: number;
  boats: BoatLocation[];
}

/** A whole-dollar "from" price, or nothing for a boat with no rate. */
const fromPrice = (boat: BoatLocation) =>
  boat.price > 0 ? `$${Math.round(boat.price).toLocaleString("en-US")}` : null;

/**
 * A pin: a pill with the boat's "from" price, or how many boats are there.
 * Opened, it turns navy and shows its boats in a card, each one a link.
 */
export default function MapPin({
  pin,
  open,
  onOpen,
  onClose,
}: {
  pin: Pin;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const position = { lat: pin.lat, lng: pin.lng };
  const [first] = pin.boats;
  const label = pin.boats.length > 1 ? `${pin.boats.length} boats` : (fromPrice(first) ?? "View");

  return (
    <>
      <AdvancedMarker
        position={position}
        onClick={onOpen}
        title={pin.boats.length > 1 ? `${pin.boats.length} boats here` : first.name}
        anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
        zIndex={open ? 1 : 0}
      >
        <span
          className={cn(
            "block cursor-pointer rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap shadow-md ring-1 ring-black/5 transition-transform hover:scale-105",
            open ? "bg-primary text-white" : "bg-white text-foreground"
          )}
        >
          {label}
        </span>
      </AdvancedMarker>

      {open ? (
        <InfoWindow
          position={position}
          onCloseClick={onClose}
          headerDisabled
          pixelOffset={[0, -16]}
        >
          <ul className="max-h-64 w-60 space-y-1 overflow-y-auto p-1">
            {pin.boats.map((boat) => (
              <li key={boat.id}>
                <Link
                  href={`/boats/${boat.id}`}
                  className="flex items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-secondary"
                >
                  <span className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-secondary">
                    {boat.imageUrl ? (
                      <Image
                        src={boat.imageUrl}
                        alt=""
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    ) : null}
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-sm leading-snug font-semibold text-foreground">
                      {boat.name}
                    </span>
                    {fromPrice(boat) ? (
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        From {fromPrice(boat)}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </InfoWindow>
      ) : null}
    </>
  );
}
