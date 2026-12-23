import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { OfferCode } from "./OfferCode";

const nothing = () => {};

function box(over: Partial<ComponentProps<typeof OfferCode>> = {}): string {
  return renderToStaticMarkup(
    <OfferCode
      applied={null}
      refused={null}
      typed=""
      checking={false}
      disabled={false}
      unconfirmed={false}
      onTyped={nothing}
      onApply={nothing}
      onRemove={nothing}
      onSignIn={nothing}
      {...over}
    />
  );
}

describe("the booking page's code box", () => {
  it("asks first, with no box", () => {
    expect(box()).toContain("Add promo code");
    expect(box()).not.toContain("<input");
  });

  it("says a code is on, what it saves, and how to take it off", () => {
    const html = box({ applied: { ok: true, code: "HOLIDAY", savesCents: 11_500, note: null } });
    expect(html).toContain("HOLIDAY applied.");
    expect(html).toContain("You save $115.00.");
    expect(html).toContain('aria-label="Remove HOLIDAY"');
    expect(html).not.toContain("<input");
  });

  it("says the note, and no saving, while the trip has no price", () => {
    const html = box({
      applied: { ok: true, code: "HOLIDAY", savesCents: 0, note: "It comes off once we price it." },
    });
    expect(html).toContain("It comes off once we price it.");
    expect(html).not.toContain("You save");
  });

  it("says why a code doesn't work beside what they typed, tied to the field", () => {
    const html = box({
      typed: "HOLIDAY",
      refused: { ok: false, code: "HOLIDAY", reason: "ENDED", message: "That code ended." },
    });
    expect(html).toContain('value="HOLIDAY"');
    expect(html).toContain('aria-invalid="true"');
    const described = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`<p id="${described}"`);
    expect(html).not.toContain("Sign in");
  });

  it("offers the sign-in only for a code that needs one, or the email check to someone signed in", () => {
    const needsOne = {
      typed: "ROBIN",
      refused: {
        ok: false as const,
        code: "ROBIN",
        reason: "SIGN_IN" as const,
        message: "Sign in to use this code.",
      },
    };
    expect(box(needsOne)).toContain(">Sign in</button>");
    const signedIn = box({ ...needsOne, unconfirmed: true });
    expect(signedIn).toContain(">Confirm your email</button>");
    expect(signedIn).not.toContain(">Sign in</button>");
  });

  it("says it's checking, and takes no second press", () => {
    const html = box({ typed: "HOLIDAY", checking: true });
    expect(html).toContain('aria-label="Checking"');
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });
});
