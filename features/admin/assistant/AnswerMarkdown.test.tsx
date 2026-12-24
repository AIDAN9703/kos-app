import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerMarkdown } from "./AnswerMarkdown";

/** An answer as the page draws it, for text a guest may have planted in what the agent read. */

const draw = (text: string) => renderToStaticMarkup(<AnswerMarkdown text={text} />);

describe("AnswerMarkdown", () => {
  it.each([
    ["an image", "Look ![a boat](https://example.com/x.png?total=1200)"],
    ["an image of ours", "![a boat](https://www.kosyachts.com/x.png)"],
    ["an image named below", "![a boat][x]\n\n[x]: https://example.com/x.png"],
    ["an image in a link", "[![a boat](https://example.com/x.png)](https://example.com)"],
    ["an HTML image", '<img src="https://example.com/x.png">'],
  ])("never draws %s", (_, text) => {
    expect(draw(text)).not.toMatch(/<img/);
  });

  it.each([
    ["another site", "[Trip](https://example.com/x)"],
    ["an address without a scheme", "[Trip](//example.com)"],
    ["a backslash", "[Trip](/\\example.com)"],
    ["a route that does something", "[Trip](/api/auth/sign-out)"],
    ["a script", "[Trip](javascript:alert(1))"],
    ["a link named below", "[Trip][x]\n\n[x]: https://example.com"],
    ["a bare address", "Trip https://example.com/x"],
    ["an address in brackets", "Trip <https://example.com/x>"],
    ["an HTML link", '<a href="https://example.com">Trip</a>'],
  ])("shows the words but no link for %s", (_, text) => {
    const html = draw(text);
    expect(html).toContain("Trip");
    expect(html).not.toMatch(/<a[ >]/);
  });

  it("shows HTML as the text it is", () => {
    expect(draw("<form action='https://example.com'>")).toContain("&lt;form");
  });

  it("links an admin page in place, and a page of the website in a new tab", () => {
    expect(draw("[KOS-1042](/admin/trips/7f0c)")).toContain('<a href="/admin/trips/7f0c">KOS-1042');
    expect(draw("[Sea Breeze](https://www.kosyachts.com/boats/sea-breeze)")).toContain(
      '<a href="https://www.kosyachts.com/boats/sea-breeze" target="_blank" rel="noopener noreferrer">'
    );
  });

  it("scrolls a wide table in its own box", () => {
    expect(draw("| Trip | Total |\n| --- | --- |\n| KOS-1042 | $200 |")).toContain(
      '<div class="overflow-x-auto"><table>'
    );
  });
});
