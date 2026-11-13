"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { AdvancedMarker, APIProvider, Map as GoogleMap } from "@vis.gl/react-google-maps";

import { MAP_ID } from "@/shared/lib/google-maps/places";
import { useMapsReady } from "@/shared/lib/google-maps/use-maps-ready";

/**
 * Where the boat is kept, on a small map with the KOS crest as its pin. The map is only
 * loaded once the section is close to the screen (most visitors never scroll
 * this far, and each map shown is a paid map load), and it waits for the
 * Maps script the site loads once (GoogleMapsScript).
 */
export function BoatLocationMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  const frame = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const ready = useMapsReady();

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNear(true);
        observer.disconnect();
      },
      { rootMargin: "400px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const position = { lat: latitude, lng: longitude };

  return (
    <div ref={frame} className="h-80 overflow-hidden rounded-card bg-secondary sm:h-96">
      {near && ready ? (
        <APIProvider apiKey="">
          <GoogleMap
            mapId={MAP_ID}
            colorScheme="LIGHT"
            defaultCenter={position}
            defaultZoom={13}
            maxZoom={16}
            // In the page's flow: the page scrolls past it, and two fingers (or ctrl) move the map.
            gestureHandling="cooperative"
            disableDefaultUI
            zoomControl
            clickableIcons={false}
            className="size-full"
          >
            <AdvancedMarker position={position} title="Where the boat is kept">
              <span className="grid size-12 place-items-center rounded-full bg-primary shadow-md ring-4 ring-white/70">
                <Image src="/icons/transparent-white-logo.webp" alt="" width={30} height={30} />
              </span>
            </AdvancedMarker>
          </GoogleMap>
        </APIProvider>
      ) : null}
    </div>
  );
}
