"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Grid2x2 } from "lucide-react";
import { Image as IKImage } from "@imagekit/next";

import { Button } from "@/shared/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/shared/components/ui/dialog";
import { getImageKitProps } from "@/shared/lib/utils/imagekit";
import { cn } from "@/shared/lib/utils/general-utils";

/** The most photos the desktop grid shows: one large, four small. The rest are in the viewer. */
const GRID_MAX = 5;

/** Where each photo sits in the desktop grid (4 columns, 2 rows), by how many there are. */
const GRID_SPANS: Record<number, string[]> = {
  1: ["col-span-4 row-span-2"],
  2: ["col-span-2 row-span-2", "col-span-2 row-span-2"],
  3: ["col-span-2 row-span-2", "col-span-2", "col-span-2"],
  4: ["col-span-2 row-span-2", "col-span-2", "", ""],
  5: ["col-span-2 row-span-2", "", "", "", ""],
};

function Photo({
  src,
  alt,
  size = "gallery",
  sizes,
  eager = false,
  className,
}: {
  src: string;
  alt: string;
  /** "gallery" for a photo of the boat, "thumb" for the viewer's strip. */
  size?: "gallery" | "thumb";
  /** How wide it shows, when that isn't most of the page. */
  sizes?: string;
  eager?: boolean;
  className?: string;
}) {
  const props = getImageKitProps(src, size, { eager });
  return (
    <IKImage
      {...props}
      sizes={sizes ?? props.sizes}
      alt={alt}
      className={cn("size-full object-cover", className)}
    />
  );
}

/**
 * The boat's photos. From 768px: a grid of up to five, the first one large,
 * with "Show all photos". On a phone: one photo at a time, swiped sideways,
 * with a count. Either way a photo opens the viewer on itself.
 */
export function BoatGallery({ images, name }: { images: string[]; name: string }) {
  /** The photo the viewer is open on; null while it's closed. */
  const [viewing, setViewing] = useState<number | null>(null);
  /** The photo the phone's strip is on, for its count. */
  const [slide, setSlide] = useState(0);
  /** The photo that opened the viewer: focus goes back to it when the viewer closes. */
  const opener = useRef<HTMLButtonElement | null>(null);
  const view = (index: number) => (event: React.MouseEvent<HTMLButtonElement>) => {
    opener.current = event.currentTarget;
    setViewing(index);
  };

  if (images.length === 0) {
    return (
      <div className="flex aspect-[2/1] items-center justify-center bg-secondary text-sm text-muted-foreground md:rounded-card">
        No photos yet
      </div>
    );
  }

  const grid = images.slice(0, GRID_MAX);
  const spans = GRID_SPANS[grid.length];

  return (
    <>
      {/* Desktop: the grid. */}
      <div className="relative hidden md:block">
        <div className="grid aspect-[21/10] grid-cols-4 grid-rows-2 gap-2 overflow-hidden rounded-card">
          {grid.map((src, index) => (
            <button
              key={src}
              type="button"
              onClick={view(index)}
              aria-label={`Open photo ${index + 1} of ${images.length}`}
              className={cn("group relative overflow-hidden bg-secondary", spans[index])}
            >
              <Photo
                src={src}
                alt={index === 0 ? name : ""}
                // A single cell is a quarter of the grid's width.
                sizes={spans[index] === "" ? "25vw" : undefined}
                eager={index === 0}
                className="transition-[filter] duration-200 group-hover:brightness-90"
              />
            </button>
          ))}
        </div>
        {images.length > 1 ? (
          <Button
            variant="secondary"
            size="chip"
            onClick={view(0)}
            className="absolute right-4 bottom-4"
          >
            <Grid2x2 aria-hidden />
            Show all photos
          </Button>
        ) : null}
      </div>

      {/* Phone: swipe through them. */}
      <div className="relative md:hidden">
        <div
          className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={(event) => {
            const strip = event.currentTarget;
            setSlide(Math.round(strip.scrollLeft / strip.clientWidth));
          }}
        >
          {images.map((src, index) => (
            <button
              key={src}
              type="button"
              onClick={view(index)}
              aria-label={`Open photo ${index + 1} of ${images.length}`}
              className="aspect-[4/3] w-full shrink-0 snap-center bg-secondary"
            >
              <Photo src={src} alt={index === 0 ? name : ""} eager={index === 0} />
            </button>
          ))}
        </div>
        {images.length > 1 ? (
          <p className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white tabular-nums">
            {slide + 1} / {images.length}
          </p>
        ) : null}
      </div>

      <PhotoViewer
        images={images}
        name={name}
        index={viewing}
        onIndex={setViewing}
        onClose={() => setViewing(null)}
        opener={opener}
      />
    </>
  );
}

/** Every photo, one at a time on black: arrows (and the arrow keys), a count, and a strip to jump. */
function PhotoViewer({
  images,
  name,
  index,
  onIndex,
  onClose,
  opener,
}: {
  images: string[];
  name: string;
  /** The photo shown; null closes the viewer. */
  index: number | null;
  onIndex: (index: number) => void;
  onClose: () => void;
  /** What opened the viewer, to hand focus back to. */
  opener: React.RefObject<HTMLButtonElement | null>;
}) {
  const open = index !== null;
  const step = (by: number) => onIndex(((index ?? 0) + by + images.length) % images.length);

  const arrow =
    "absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      {/* The dialog's own close button, turned white for the black page. */}
      <DialogContent
        // The title says it all: there's no description to point at.
        aria-describedby={undefined}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") step(1);
          if (event.key === "ArrowLeft") step(-1);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus();
        }}
        className="flex h-dvh max-h-none w-screen max-w-none flex-col gap-0 rounded-none border-0 bg-black p-0 [&>button]:text-white [&>button]:hover:bg-white/15 [&>button]:hover:text-white"
      >
        <DialogTitle className="sr-only">Photos of {name}</DialogTitle>
        {open ? (
          <>
            <div className="relative min-h-0 flex-1">
              <Photo
                key={images[index]}
                src={images[index]}
                alt={`${name}, photo ${index + 1}`}
                sizes="100vw"
                eager
                className="object-contain px-2 py-12 sm:px-16"
              />
              {images.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => step(-1)}
                    aria-label="Previous photo"
                    className={cn(arrow, "left-3")}
                  >
                    <ChevronLeft className="size-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => step(1)}
                    aria-label="Next photo"
                    className={cn(arrow, "right-3")}
                  >
                    <ChevronRight className="size-5" />
                  </button>
                </>
              ) : null}
              <p className="absolute top-4 left-1/2 -translate-x-1/2 text-sm font-medium text-white tabular-nums">
                {index + 1} / {images.length}
              </p>
            </div>

            <div className="flex shrink-0 justify-start gap-2 overflow-x-auto px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:justify-center">
              {images.map((src, i) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => onIndex(i)}
                  aria-label={`Photo ${i + 1}`}
                  aria-current={i === index}
                  className={cn(
                    "h-14 w-20 shrink-0 overflow-hidden rounded-md transition-opacity",
                    i === index ? "ring-2 ring-white" : "opacity-50 hover:opacity-90"
                  )}
                >
                  <Photo src={src} alt="" size="thumb" />
                </button>
              ))}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
