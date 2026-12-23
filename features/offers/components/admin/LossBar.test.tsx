import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { offerExample } from "../../domain/offer-rules";
import { LossBar } from "./LossBar";

describe("the bar on a discount that loses money", () => {
  const html = renderToStaticMarkup(
    <LossBar
      example={offerExample({ percentBps: 2000, amountCents: null, minCharterCents: null }, 399)}
      saving={false}
      action="Create anyway"
      onAccept={() => {}}
      onEdit={() => {}}
    />
  );

  it("says how much, on which charter", () => {
    expect(html).toContain("About $71 on a $1,150 charter");
  });

  it("takes the focus on Edit discount, so a second Enter never accepts the loss", () => {
    const focused = html.match(/<button[^>]*autofocus[^>]*>([^<]*)/gi);
    expect(focused).toHaveLength(1);
    expect(focused![0]).toMatch(/Edit discount$/);
  });
});
