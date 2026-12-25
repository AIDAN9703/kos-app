import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined }),
  usePathname: () => "/boats/search",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/features/boats/components/BoatListingCard", () => ({ default: () => null }));

const { default: SearchResults } = await import("./SearchResults");
const { SearchURLProvider } = await import("@/features/search/hooks/useSearchURL");

const PLACES = [{ label: "Naples", href: "/boats/search?near=Naples", photo: null }];

/** The results page with nothing found. */
const page = (query: string, region: string | null, places = PLACES) => {
  nav.query = query;
  return renderToStaticMarkup(
    <SearchURLProvider>
      <SearchResults
        boats={[]}
        totalCount={0}
        currentPage={1}
        totalPages={0}
        showMap={false}
        region={region}
        places={places}
      />
    </SearchURLProvider>
  );
};
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'");
const heading = (html: string) => text(html.match(/<h1.*?<\/h1>/)![0]);

beforeEach(() => {
  nav.query = "";
});

describe("the results' heading", () => {
  it("names the place or the region searched, and neither for the whole fleet", () => {
    expect(heading(page("", null))).toBe("Boat rentals & charters");
    expect(heading(page("near=Naples%2C+FL%2C+USA", null))).toBe(
      "Boat rentals & charters in Naples, FL, USA"
    );
    expect(heading(page("region=hamptons", "Hamptons"))).toBe("Hamptons boat rentals & charters");
  });
});

describe("a search that found nothing", () => {
  it("offers the places with boats and the request form", () => {
    const html = page("region=narnia", "narnia");
    expect(text(html)).toContain(
      "Try fewer filters or one of these places. You can also send us a request and we'll reply within 24 hours."
    );
    expect(html).toContain('href="/#request-to-book"');
    expect(html).toContain('href="/boats/search?near=Naples"');
    expect(html).toContain("Clear all filters");
  });

  it("doesn't mention places when there are none to offer", () => {
    expect(text(page("", null, []))).toContain("Try fewer filters. You can also");
  });
});
