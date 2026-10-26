import { describe, expect, it } from "vitest";
import { renderEmail, renderSms } from "./index";

describe("guest.reply (Reply from a lead or a trip)", () => {
  it("sends their words as written: each line a paragraph, no greeting of ours, the trip in the subject", () => {
    const email = renderEmail("guest.reply", {
      text: "Hi Maria,\n\nKismet is free on the 7th.\nWant me to hold it?",
      tripRef: "KOS-1042",
    });
    expect(email.subject).toBe("About your trip KOS-1042 — KOS Yachts");
    expect(email.previewText).toBe("Hi Maria, Kismet is free on the 7th. Want me to hold it?");
    expect(email.text.startsWith("Hi Maria,\n\nKismet is free on the 7th.\n\nWant me to hold it?\n\nWarm regards,\nKOS Yachts")).toBe(true);
    expect(email.text.match(/Hi Maria/g)).toHaveLength(1);
  });

  it("a lead's reply has no trip; a long message is cut at a word in the preview", () => {
    const long = `${"word ".repeat(40)}end`;
    const email = renderEmail("guest.reply", { text: long, tripRef: null });
    expect(email.subject).toBe("Your charter with KOS Yachts");
    expect(email.previewText.endsWith("word…")).toBe(true);
    expect(email.previewText.length).toBeLessThanOrEqual(111);
  });

  it("texts on one line, signed KOS Yachts", () => {
    expect(renderSms("guest.reply", { text: "Hi Maria,\n  Kismet is free.", tripRef: null })).toBe(
      "KOS Yachts: Hi Maria, Kismet is free."
    );
  });
});
