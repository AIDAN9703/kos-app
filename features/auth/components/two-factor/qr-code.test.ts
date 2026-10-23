import { describe, expect, it } from "vitest";

import {
  byteCapacity,
  encodeQr,
  formatBits,
  numDataCodewords,
  qrPath,
  versionBits,
  type QrCode,
  type QrErrorCorrection,
} from "./qr-code";

const TOTP_URI =
  "otpauth://totp/KOS%20Yachts:aidan.alexander%40example.com?secret=MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43UOV3HO6DZPJAUEQ2EIVDEOSCJJJFUYTKOJ5IFCUSTKRKVMV2YLFNA&issuer=KOS+Yachts&digits=6&period=30";

// ---------------------------------------------------------------------------
// A reader for the symbols the encoder makes, written from the spec's side:
// it finds the mask from the format bits, walks the zigzag, splits the blocks
// and checks every block's Reed–Solomon syndromes before reading the bytes.
// ---------------------------------------------------------------------------

// Versions 1–11 from the spec's table: [error-correction codewords per block, blocks].
// prettier-ignore
const BLOCK_SHAPES: Record<QrErrorCorrection, [number, number][]> = {
  L: [[7, 1], [10, 1], [15, 1], [20, 1], [26, 1], [18, 2], [20, 2], [24, 2], [30, 2], [18, 4], [20, 4]],
  M: [[10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5], [30, 5]],
  Q: [[13, 1], [22, 1], [18, 2], [26, 2], [18, 4], [24, 4], [18, 6], [22, 6], [20, 8], [24, 8], [28, 8]],
  H: [[17, 1], [28, 1], [22, 2], [16, 4], [22, 4], [28, 4], [26, 5], [26, 6], [24, 8], [28, 8], [24, 11]],
};

function gfMul(a: number, b: number): number {
  let result = 0;
  while (b > 0) {
    if (b & 1) result ^= a;
    a <<= 1;
    if (a & 0x100) a ^= 0x11d;
    b >>= 1;
  }
  return result;
}

function gfPow(base: number, exponent: number): number {
  let result = 1;
  for (let i = 0; i < exponent; i++) result = gfMul(result, base);
  return result;
}

/** c(α^j) for a codeword block read as a polynomial, highest power first. */
function syndrome(block: number[], j: number): number {
  const x = gfPow(2, j);
  return block.reduce((acc, coefficient) => gfMul(acc, x) ^ coefficient, 0);
}

function isFunctionModule(qr: QrCode, x: number, y: number): boolean {
  const { size, version } = qr;
  if (x === 6 || y === 6) return true;
  if ((x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8)) return true;
  if (version >= 7 && ((x >= size - 11 && y < 6) || (y >= size - 11 && x < 6))) return true;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    const step = Math.floor((version * 8 + numAlign * 3 + 5) / (numAlign * 4 - 4)) * 2;
    const centres = [6];
    for (let i = 0, pos = size - 7; i < numAlign - 1; i++, pos -= step) centres.splice(1, 0, pos);
    for (const cx of centres) {
      for (const cy of centres) {
        const onFinder =
          (cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6);
        if (!onFinder && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2) return true;
      }
    }
  }
  return false;
}

function maskAt(mask: number, x: number, y: number): boolean {
  return [
    (x + y) % 2 === 0,
    y % 2 === 0,
    x % 3 === 0,
    (x + y) % 3 === 0,
    (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    ((x * y) % 2) + ((x * y) % 3) === 0,
    (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ][mask];
}

function readFormat(qr: QrCode): number {
  const m = qr.modules;
  const positions: [number, number][] = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  return positions.reduce((bits, [x, y], i) => bits | (Number(m[y][x]) << i), 0);
}

function decode(qr: QrCode, ecl: QrErrorCorrection): { text: string; syndromesZero: boolean } {
  const mask = [0, 1, 2, 3, 4, 5, 6, 7].find(
    (candidate) => formatBits(ecl, candidate) === readFormat(qr)
  );
  if (mask === undefined) throw new Error("No format match");

  const bits: number[] = [];
  const { size } = qr;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (isFunctionModule(qr, x, y)) continue;
        bits.push(Number(qr.modules[y][x] !== maskAt(mask, x, y)));
      }
    }
    upward = !upward;
  }
  const codewords: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    codewords.push(bits.slice(i, i + 8).reduce((byte, b) => (byte << 1) | b, 0));
  }

  const [eccLength, numBlocks] = BLOCK_SHAPES[ecl][qr.version - 1];
  const dataTotal = numDataCodewords(qr.version, ecl);
  const total = dataTotal + eccLength * numBlocks;
  const shortData = Math.floor(dataTotal / numBlocks);
  const longBlocks = dataTotal % numBlocks;
  const dataLengths = Array.from(
    { length: numBlocks },
    (_, i) => shortData + (i >= numBlocks - longBlocks ? 1 : 0)
  );
  const blocks: number[][] = dataLengths.map(() => []);
  let k = 0;
  for (let i = 0; i < shortData + 1; i++) {
    blocks.forEach((block, j) => {
      if (i < dataLengths[j]) block.push(codewords[k++]);
    });
  }
  for (let i = 0; i < eccLength; i++) blocks.forEach((block) => block.push(codewords[k++]));
  expect(k).toBe(total);

  const syndromesZero = blocks.every((block) =>
    Array.from({ length: eccLength }, (_, j) => syndrome(block, j)).every((s) => s === 0)
  );

  const data = blocks.flatMap((block, j) => block.slice(0, dataLengths[j]));
  const stream = data.flatMap((byte) =>
    Array.from({ length: 8 }, (_, i) => (byte >>> (7 - i)) & 1)
  );
  const read = (offset: number, length: number) =>
    stream.slice(offset, offset + length).reduce((v, b) => (v << 1) | b, 0);
  expect(read(0, 4)).toBe(0b0100);
  const countBits = qr.version <= 9 ? 8 : 16;
  const count = read(4, countBits);
  const bytes = Uint8Array.from({ length: count }, (_, i) => read(4 + countBits + i * 8, 8));
  return { text: new TextDecoder().decode(bytes), syndromesZero };
}

describe("capacities", () => {
  it("match the spec's data codewords", () => {
    expect(numDataCodewords(1, "L")).toBe(19);
    expect(numDataCodewords(1, "M")).toBe(16);
    expect(numDataCodewords(1, "Q")).toBe(13);
    expect(numDataCodewords(1, "H")).toBe(9);
    expect(numDataCodewords(7, "M")).toBe(124);
    expect(numDataCodewords(10, "M")).toBe(216);
    expect(numDataCodewords(40, "L")).toBe(2956);
    expect(numDataCodewords(40, "M")).toBe(2334);
    expect(numDataCodewords(40, "Q")).toBe(1666);
    expect(numDataCodewords(40, "H")).toBe(1276);
  });

  it("match the spec's byte-mode capacities", () => {
    expect(byteCapacity(1, "L")).toBe(17);
    expect(byteCapacity(1, "M")).toBe(14);
    expect(byteCapacity(1, "H")).toBe(7);
    expect(byteCapacity(10, "M")).toBe(213);
    expect(byteCapacity(40, "L")).toBe(2953);
  });

  it("grow with the version at every level", () => {
    for (const ecl of ["L", "M", "Q", "H"] as const) {
      for (let v = 2; v <= 40; v++)
        expect(numDataCodewords(v, ecl)).toBeGreaterThan(numDataCodewords(v - 1, ecl));
    }
  });
});

describe("format and version bits", () => {
  it("match the spec's tables", () => {
    expect(formatBits("L", 0)).toBe(0b111011111000100);
    expect(formatBits("L", 1)).toBe(0b111001011110011);
    expect(formatBits("M", 0)).toBe(0b101010000010010);
    expect(formatBits("M", 1)).toBe(0b101000100100101);
    expect(formatBits("M", 7)).toBe(0b100101010100000);
    expect(formatBits("Q", 0)).toBe(0b011010101011111);
    expect(formatBits("H", 0)).toBe(0b001011010001001);
    expect(versionBits(7)).toBe(0x07c94);
    expect(versionBits(8)).toBe(0x085bc);
    expect(versionBits(40)).toBe(0x28c69);
  });
});

describe("encodeQr", () => {
  it("picks the smallest version that fits", () => {
    expect(encodeQr("x".repeat(14), "M").version).toBe(1);
    expect(encodeQr("x".repeat(15), "M").version).toBe(2);
    expect(encodeQr(TOTP_URI, "M").version).toBeGreaterThanOrEqual(8);
  });

  it("draws the finder, timing and dark modules", () => {
    const qr = encodeQr(TOTP_URI, "M");
    const m = qr.modules;
    expect(qr.size).toBe(qr.version * 4 + 17);
    for (const [ox, oy] of [
      [0, 0],
      [qr.size - 7, 0],
      [0, qr.size - 7],
    ]) {
      for (let i = 0; i < 7; i++) {
        expect(m[oy][ox + i]).toBe(true);
        expect(m[oy + 6][ox + i]).toBe(true);
        expect(m[oy + i][ox]).toBe(true);
        expect(m[oy + i][ox + 6]).toBe(true);
      }
      expect(m[oy + 1][ox + 1]).toBe(false);
      expect(m[oy + 3][ox + 3]).toBe(true);
    }
    for (let i = 8; i < qr.size - 8; i++) {
      expect(m[6][i]).toBe(i % 2 === 0);
      expect(m[i][6]).toBe(i % 2 === 0);
    }
    expect(m[qr.size - 8][8]).toBe(true);
  });

  it("writes both copies of the format bits", () => {
    const qr = encodeQr(TOTP_URI, "M");
    const m = qr.modules;
    const second = [
      ...Array.from({ length: 8 }, (_, i) => m[8][qr.size - 1 - i]),
      ...Array.from({ length: 7 }, (_, i) => m[qr.size - 7 + i][8]),
    ].reduce((bits, dark, i) => bits | (Number(dark) << i), 0);
    expect(second).toBe(readFormat(qr));
  });

  it.each([
    ["x".repeat(14), "M"],
    ["Hello, KOS Yachts!", "L"],
    ["Hello, KOS Yachts!", "Q"],
    ["Hello", "H"],
    ["ünïcödé ⛵", "M"],
    ["a".repeat(100), "M"],
    [TOTP_URI, "M"],
    [`${TOTP_URI}&x=${"y".repeat(40)}`, "M"],
    ["b".repeat(200), "L"],
  ] as const)("reads back %#", (text, ecl) => {
    const qr = encodeQr(text, ecl);
    const { text: read, syndromesZero } = decode(qr, ecl);
    expect(syndromesZero).toBe(true);
    expect(read).toBe(text);
  });

  it("refuses more than a version 40 symbol holds", () => {
    expect(() => encodeQr("x".repeat(2954), "L")).toThrow(RangeError);
  });
});

describe("qrPath", () => {
  it("draws one subpath per run of dark modules, inside the quiet zone", () => {
    const qr = encodeQr("x", "M");
    const path = qrPath(qr, 4);
    expect(path.startsWith("M4 4h7v1h-7z")).toBe(true);
    const darkModules = qr.modules.flat().filter(Boolean).length;
    const drawn = [...path.matchAll(/h(\d+)v1/g)].reduce((sum, match) => sum + Number(match[1]), 0);
    expect(drawn).toBe(darkModules);
  });
});
