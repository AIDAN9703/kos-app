import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const readUrl = vi.fn(() => new URLSearchParams("near=Miami&passengers=4"));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/boats/search",
  useSearchParams: readUrl,
}));

const { default: SearchBar, NewSearchBar } = await import("./SearchBar");

/**
 * The home page's search must not read the URL: a component that does drops
 * the whole boundary around it out of the page's first HTML, and on the home
 * page that boundary is every section.
 */
describe("SearchBar", () => {
  it("the home page's search draws without reading the URL", () => {
    const html = renderToStaticMarkup(<NewSearchBar />);
    expect(readUrl).not.toHaveBeenCalled();
    expect(html).toContain('role="search"');
    expect(html).toContain("Add guests");
  });

  it("the top bar's search starts from the results page's search", () => {
    const html = renderToStaticMarkup(<SearchBar size="bar" />);
    expect(readUrl).toHaveBeenCalled();
    expect(html).toContain("4 guests");
    expect(html).toContain("Miami");
  });
});
