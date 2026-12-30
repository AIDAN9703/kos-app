"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { APIProvider, Map as GoogleMap, useMap, type MapEvent } from "@vis.gl/react-google-maps";

import type { BoatLocation } from "@/features/boats/boat.types";
import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import { Button } from "@/shared/components/ui/button";
import {
  DEFAULT_US_BOUNDS,
  DEFAULT_US_CENTER,
  DEFAULT_US_ZOOM,
  MAP_RESTRICTIONS,
} from "@/shared/lib/constants/map-constants";
import { MAP_ID } from "@/shared/lib/google-maps/places";
import { useMapsReady } from "@/shared/lib/google-maps/use-maps-ready";
import MapPin, { type Pin } from "./MapPin";

type Box = { ne: { lat: number; lng: number }; sw: { lat: number; lng: number } };

interface SearchMapProps {
  /** The boats loaded so far that have a spot on the map. */
  locations: BoatLocation[];
  /** The search they answer (searchKey): the map is placed again only when it changes. */
  search: string;
  /** The area being searched, when there is one: the map opens on it. */
  boundingBox?: Box;
}

const boxKey = (box: Box) => [box.ne.lat, box.ne.lng, box.sw.lat, box.sw.lng].join(",");

/** Boats at the same spot (the same dock, to about a metre) share one pin. */
function pinsFor(locations: BoatLocation[]): Pin[] {
  const bySpot = new Map<string, Pin>();
  for (const boat of locations) {
    const key = `${boat.latitude.toFixed(5)},${boat.longitude.toFixed(5)}`;
    const pin = bySpot.get(key);
    if (pin) pin.boats.push(boat);
    else bySpot.set(key, { key, lat: boat.latitude, lng: boat.longitude, boats: [boat] });
  }
  return [...bySpot.values()];
}

/**
 * The search's map: a pin for each boat loaded so far (or each dock), and
 * "Search this area" once it's been moved. It waits for the Maps script the
 * site loads once (GoogleMapsScript); the provider here only reads it.
 */
export default function SearchMap(props: SearchMapProps) {
  if (!useMapsReady()) return <div className="size-full animate-pulse bg-secondary" aria-hidden />;
  return (
    <APIProvider apiKey="">
      <MapWithPins {...props} />
    </APIProvider>
  );
}

function MapWithPins({ locations, search, boundingBox }: SearchMapProps) {
  const map = useMap();
  const { updateSearchParams } = useSearchURL();
  const pins = useMemo(() => pinsFor(locations), [locations]);
  const [openPin, setOpenPin] = useState<string | null>(null);
  /** The map has been moved off what the results show. */
  const [moved, setMoved] = useState(false);

  /** The view the map came to rest on after it was last placed, to tell a real move from that. */
  const placedView = useRef<string | null>(null);
  /** The area last sent by "Search this area": the map is already on it, so it isn't placed again. */
  const sentBox = useRef<string | null>(null);

  // Place the map: on the area searched, else around the boats found, else on the whole coast.
  // More boats loading under the same search add their pins and leave the view alone.
  const searched = boundingBox ? boxKey(boundingBox) : null;
  useEffect(() => {
    if (!map) return;
    if (searched !== null && searched === sentBox.current) return;
    const bounds = new google.maps.LatLngBounds();
    if (boundingBox) {
      bounds.extend(boundingBox.sw);
      bounds.extend(boundingBox.ne);
    } else if (pins.length > 0) {
      pins.forEach((pin) => bounds.extend({ lat: pin.lat, lng: pin.lng }));
    } else {
      bounds.extend(DEFAULT_US_BOUNDS.sw);
      bounds.extend(DEFAULT_US_BOUNDS.ne);
    }
    placedView.current = null;
    // An area is shown edge to edge; boats get room around them for their pins.
    map.fitBounds(bounds, boundingBox ? 0 : 64);
    // `searched` stands for boundingBox, a new object on every render; the pins are read as
    // they are when the search changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, searched, search]);

  /** The map came to rest: the first time after being placed is that view; any other is a move. */
  function onIdle({ map: at }: MapEvent) {
    const view = at.getBounds()?.toUrlValue(4);
    if (!view) return;
    if (placedView.current === null) {
      placedView.current = view;
      setMoved(false);
    } else if (view !== placedView.current) {
      setMoved(true);
    }
  }

  function searchThisArea() {
    const bounds = map?.getBounds();
    if (!bounds) return;
    const ne = bounds.getNorthEast();
    const sw = bounds.getSouthWest();
    const box = { ne: { lat: ne.lat(), lng: ne.lng() }, sw: { lat: sw.lat(), lng: sw.lng() } };
    sentBox.current = boxKey(box);
    placedView.current = bounds.toUrlValue(4);
    setMoved(false);
    setOpenPin(null);
    // The area no longer has a place's name, or a region's boats: it's what the map shows.
    updateSearchParams({
      near: null,
      region: null,
      zoom_level: null,
      ne_lat: box.ne.lat,
      ne_lng: box.ne.lng,
      sw_lat: box.sw.lat,
      sw_lng: box.sw.lng,
    });
  }

  return (
    <div className="relative size-full">
      <GoogleMap
        mapId={MAP_ID}
        colorScheme="LIGHT"
        defaultCenter={DEFAULT_US_CENTER}
        defaultZoom={DEFAULT_US_ZOOM}
        minZoom={3}
        maxZoom={15}
        restriction={MAP_RESTRICTIONS}
        // The map is its own pane, so scrolling over it zooms it.
        gestureHandling="greedy"
        disableDefaultUI
        zoomControl
        clickableIcons={false}
        onIdle={onIdle}
        onClick={() => setOpenPin(null)}
        className="size-full"
      >
        {pins.map((pin) => (
          <MapPin
            key={pin.key}
            pin={pin}
            open={openPin === pin.key}
            onOpen={() => setOpenPin(pin.key)}
            onClose={() => setOpenPin(null)}
          />
        ))}
      </GoogleMap>

      <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center">
        {moved ? (
          <Button
            variant="secondary"
            size="chip"
            onClick={searchThisArea}
            className="pointer-events-auto bg-white shadow-overlay hover:bg-secondary"
          >
            Search this area
          </Button>
        ) : pins.length === 0 ? (
          <p className="rounded-full bg-white px-4 py-2 text-sm font-medium text-foreground shadow-overlay">
            No boats on the map here
          </p>
        ) : null}
      </div>
    </div>
  );
}
