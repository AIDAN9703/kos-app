import { describe, expect, it } from "vitest";
import { drawQr, qrSvg } from "./qr-code";

const LINK = "https://www.kosyachts.com/offer/HOLIDAY";

function drawn(link: string, px: number) {
  const rects: { fill: string; x: number; y: number; w: number; h: number }[] = [];
  const ctx = {
    fillStyle: "",
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ fill: this.fillStyle, x, y, w, h });
    },
  };
  drawQr(ctx, link, px);
  return { ground: rects[0], squares: rects.slice(1) };
}

describe("an offer's QR code", () => {
  it("is a square of black on white, whatever theme is behind it", () => {
    const svg = decodeURIComponent(qrSvg(LINK));
    expect(svg).toMatch(/viewBox="0 0 (\d+) \1"/);
    expect(svg).toContain('<rect fill="white"');
    expect(svg).toContain('<path fill="black"');
  });

  // The shortest code there is and the longest: they give QR codes of different sizes.
  it.each([LINK, LINK.replace("HOLIDAY", "SAIL"), LINK.replace("HOLIDAY", "A".repeat(20))])(
    "is drawn sharp, with a clear white edge: %s",
    (link) => {
      const { ground, squares } = drawn(link, 1024);
      expect(ground).toEqual({ fill: "white", x: 0, y: 0, w: 1024, h: 1024 });
      const { w } = squares[0];
      for (const s of squares) {
        expect(s).toMatchObject({ fill: "black", w, h: w });
        expect(Number.isInteger(s.x) && Number.isInteger(s.y)).toBe(true);
        expect(Math.min(s.x, s.y)).toBeGreaterThanOrEqual(4 * w);
        expect(Math.max(s.x, s.y) + w).toBeLessThanOrEqual(1024 - 4 * w);
      }
    }
  );

  it("is the same code in both files", () => {
    const inSvg = decodeURIComponent(qrSvg(LINK)).match(/M\d+,\d+h/g);
    expect(drawn(LINK, 1024).squares).toHaveLength(inSvg?.length ?? 0);
  });
});
