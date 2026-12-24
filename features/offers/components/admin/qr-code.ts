import { encode, renderSVG } from "uqr";

/** Medium correction still scans with a crease or a stain. The standard asks for four clear squares around it. */
const QR = { ecc: "M", border: 4 } as const;

/** The link's QR code as an SVG address: the picture on the page, and the file for print. */
export const qrSvg = (link: string): string =>
  `data:image/svg+xml,${encodeURIComponent(renderSVG(link, QR))}`;

/** Draws it over a square of `px` pixels, in whole pixels so the squares stay sharp. */
export function drawQr(
  ctx: Pick<CanvasRenderingContext2D, "fillStyle" | "fillRect">,
  link: string,
  px: number
): void {
  const { data, size } = encode(link, QR);
  const square = Math.floor(px / size);
  const start = Math.floor((px - square * size) / 2);
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = "black";
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) ctx.fillRect(start + x * square, start + y * square, square, square);
    })
  );
}
