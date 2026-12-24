import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FleetPhotos } from "@/features/marketing/studio.types";

vi.mock("@/features/marketing/studio.actions", () => ({ loadFleetPhotos: vi.fn() }));

const { BoatPhotos } = await import("./FleetPhotosDialog");
const { ImageField } = await import("./ImageField");

const PHOTO = "https://ik.imagekit.io/demo/boats/sunset.jpg";
const nothing = () => {};
const html = (element: ReactElement) => renderToStaticMarkup(element);

describe("the image field", () => {
  const field = (url: string | null) =>
    html(
      <ImageField id="post-image" url={url} error={null} onChange={nothing} onUploading={nothing} />
    );

  it("takes an upload or one of the fleet's photos", () => {
    const out = field(null);
    expect(out).toContain("Upload image");
    expect(out).toMatch(
      /<button id="post-image-fleet" type="button"[^>]*>.*Fleet photos<\/button>/
    );
  });

  it("only offers to remove the image it has", () => {
    const out = field(PHOTO);
    expect(out).toContain('aria-label="Remove image"');
    expect(out).not.toContain("Fleet photos");
  });
});

describe("the fleet's photos", () => {
  const boat = (name: string, photos: string[]): FleetPhotos => ({ boatId: name, name, photos });
  const photos = (boats: FleetPhotos[]) => html(<BoatPhotos boats={boats} onSelect={nothing} />);

  it("start with the first boat's, each a button with a name", () => {
    const out = photos([boat("Reef Runner", [PHOTO, `${PHOTO}?v=2`]), boat("Blue Moon", [PHOTO])]);
    expect([...out.matchAll(/aria-label="([^"]*)"/g)].map(([, label]) => label)).toEqual([
      "Reef Runner, photo 1 of 2",
      "Reef Runner, photo 2 of 2",
    ]);
    expect(out).toContain('role="combobox"');
  });

  it("say when there are none", () => {
    expect(photos([])).toContain("No fleet photos.");
  });
});
