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

type ListState = Partial<
  Pick<
    Parameters<typeof SearchResults>[0],
    "boats" | "totalCount" | "hasMore" | "loadingMore" | "failed"
  >
>;

/** The results page: with nothing found, unless `list` says what's loaded. */
const page = (query: string, region: string | null, places = PLACES, list: ListState = {}) => {
  nav.query = query;
  return renderToStaticMarkup(
    <SearchURLProvider>
      <SearchResults
        boats={[]}
        totalCount={0}
        hasMore={false}
        loadingMore={false}
        failed={false}
        {...list}
        onLoadMore={() => undefined}
        showMap={false}
        region={region}
        places={places}
      />
    </SearchURLProvider>
  );
};

/** So many boats, as far as the list cares: their ids. */
const boats = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `boat-${i}` })) as ListState["boats"];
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

describe("a list with more boats than are loaded", () => {
  it("counts every boat it found, with no page numbers", () => {
    const html = text(page("", null, PLACES, { boats: boats(12), totalCount: 173, hasMore: true }));
    expect(html).toContain("173 boats");
    expect(html).not.toContain("Page ");
    expect(html).toContain("Show more boats");
  });

  it("says so while the next ones load, and offers another try when they didn't arrive", () => {
    const more = { boats: boats(12), totalCount: 173, hasMore: true };
    expect(text(page("", null, PLACES, { ...more, loadingMore: true }))).toContain(
      "Loading more boats"
    );
    const failed = text(page("", null, PLACES, { ...more, failed: true }));
    expect(failed).toContain("We couldn't load more boats.");
    expect(failed).toContain("Try again");
  });

  it("says when a long list is over, and nothing under a short one", () => {
    expect(text(page("", null, PLACES, { boats: boats(30), totalCount: 30 }))).toContain(
      "That's all 30 boats."
    );
    expect(text(page("", null, PLACES, { boats: boats(5), totalCount: 5 }))).not.toContain(
      "That's all"
    );
  });
});
