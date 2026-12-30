import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import HeroSection from "./HeroSection";

vi.mock("@/features/search/places.data", () => ({ getPlaces: async () => [] }));

afterEach(() => vi.unstubAllEnvs());

/** The island photo is on trial: only the live site keeps the photo from before. */
describe("HeroSection's photo", () => {
  it("is the Miami skyline on the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const html = renderToStaticMarkup(await HeroSection());
    expect(html).toContain("hero-bg.jpg");
    expect(html).not.toContain("hero-island.jpg");
  });

  it("is the island on the dev site", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const html = renderToStaticMarkup(await HeroSection());
    expect(html).toContain("hero-island.jpg");
    expect(html).not.toContain("hero-bg.jpg");
  });
});
