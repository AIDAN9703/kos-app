import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PublishRow } from "./PublishRow";

const PHOTO = "https://ik.imagekit.io/demo/boats/sunset.jpg";

const html = (element: ReactElement) => renderToStaticMarkup(element);
/** What can be pressed, by its words. */
const buttons = (markup: string) =>
  [...markup.matchAll(/<(?:a|button)[^>]*>(.*?)<\/(?:a|button)>/g)].map(([, inside]) =>
    inside.replace(/<[^>]+>/g, "")
  );

describe("the Publish row", () => {
  it("has the caption and the image, and Share only once a phone can take the file", () => {
    const out = html(<PublishRow caption="Golden hour." imageUrl={PHOTO} title="Sunset reel" />);
    expect(buttons(out)).toEqual(["Copy caption", "Download image"]);
    expect(out).toContain('role="group" aria-label="Publish"');
    // The sheet's own button is its gold one.
    expect(out).not.toMatch(/\bbg-primary\b/);
  });

  it("leaves out what the post doesn't have", () => {
    expect(buttons(html(<PublishRow caption="" imageUrl={PHOTO} title="Reel" />))).toEqual([
      "Download image",
    ]);
    expect(buttons(html(<PublishRow caption="Hi" imageUrl={null} title="Reel" />))).toEqual([
      "Copy caption",
    ]);
    expect(html(<PublishRow caption="" imageUrl={null} title="Reel" />)).not.toContain("Publish");
  });

  it("opens another host's photo in a tab of its own", () => {
    const elsewhere = "https://images.example.com/boat.jpg";
    const out = html(<PublishRow caption="" imageUrl={elsewhere} title="Reel" />);
    expect(buttons(out)).toEqual(["Open image"]);
    expect(out).toContain(`href="${elsewhere}" target="_blank"`);
  });

  it("has other ways to publish under it", () => {
    const out = html(
      <PublishRow caption="Hi" imageUrl={null} title="Reel">
        <button>Schedule in Buffer</button>
      </PublishRow>
    );
    expect(buttons(out)).toEqual(["Copy caption", "Schedule in Buffer"]);
  });
});
