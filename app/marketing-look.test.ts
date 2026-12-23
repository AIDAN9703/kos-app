import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The Marketing look (globals.css, html:has([data-marketing-theme])): every
 * pair it ships holds its WCAG contrast, read from the values themselves,
 * and it reaches only pages under /admin/marketing. Text is 4.5:1; the
 * shape of a control and a chart's marks are 3:1.
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const css = read("./globals.css");

const MARKETING = "\nhtml:has([data-marketing-theme]) {\n";

/** The names and values a rule sets, from its opening line to its first nested rule or its end. */
function declarations(opening: string): Map<string, string> {
  const start = css.indexOf(opening);
  expect(start, opening.trim()).toBeGreaterThan(-1);
  const body = css.slice(start + opening.length).split(/\n {2}\S[^\n;]*\{\n|\n\}/)[0];
  return new Map(
    [...body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [name, value])
  );
}

const root = declarations("\n:root {\n");
const admin = declarations('html:has([data-marketing-theme]) [data-slot="top-band"] {\n');
const look = declarations(MARKETING);

/** A token's color on a Marketing page, as #rrggbb. */
function color(name: string): string {
  const value = look.get(name) ?? admin.get(name) ?? root.get(name) ?? "";
  if (value === "var(--color-dark-bg)") return "#0e1b27";
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
  const hex = short
    ? `#${short
        .slice(1)
        .map((c) => c + c)
        .join("")}`
    : value;
  expect(hex, name).toMatch(/^#[0-9a-f]{6}$/);
  return hex;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [light, dark] = [luminance(color(a)), luminance(color(b))].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const TEXT = 4.5;
const SHAPE = 3;
const PANEL = "--glass";
const PAGE = "--background";
const WELL = "--field";

const PAIRS: [on: string, under: string, least: number][] = [
  ...[PANEL, PAGE, WELL, "--glass-solid", "--accent"].flatMap(
    (under): [string, string, number][] => [
      ["--foreground", under, TEXT],
      ["--muted-foreground", under, TEXT],
    ]
  ),
  ...["--primary-strong", "--success", "--warning", "--info", "--destructive"].flatMap(
    (text): [string, string, number][] => [
      [text, PANEL, TEXT],
      [text, PAGE, TEXT],
      [text, WELL, TEXT],
    ]
  ),
  ["--accent-foreground", "--accent", TEXT],
  ["--secondary-foreground", "--secondary", TEXT],
  ["--secondary-foreground", "--secondary-hover", TEXT],
  // Buttons: the label, then the shape against what it sits on.
  ["--primary-foreground", "--primary", TEXT],
  ["--primary-foreground", "--primary-hover", TEXT],
  ["--control-foreground", "--control", TEXT],
  ["--control-foreground", "--control-hover", TEXT],
  ["--destructive-foreground", "--destructive", TEXT],
  ["--ink-foreground", "--ink", TEXT],
  ["--ink-foreground", "--ink-hover", TEXT],
  ["--ink", "--stop", SHAPE],
  ...["--primary", "--control", "--destructive", "--stop", "--input", "--ring"].flatMap(
    (shape): [string, string, number][] => [
      [shape, PANEL, SHAPE],
      [shape, PAGE, SHAPE],
    ]
  ),
  ["--input", WELL, SHAPE],
  // What's picked, on its label, its track, the page (the rail) and a choice card.
  ["--picked-foreground", "--picked", TEXT],
  ["--picked", WELL, SHAPE],
  ["--picked", PAGE, SHAPE],
  ["--picked", "--secondary", SHAPE],
  ["--stop-foreground", "--stop", TEXT],
  // Body text on the soft fills (Notice tone "success").
  ["--foreground", "--success-soft", TEXT],
  ["--foreground", "--warning-soft", TEXT],
  ["--foreground", "--info-soft", TEXT],
  ["--foreground", "--destructive-soft", TEXT],
  ...["neutral", "info", "sending", "success", "warning", "offer", "destructive"].flatMap(
    (tone): [string, string, number][] => [
      [`--badge-${tone}-foreground`, `--badge-${tone}`, TEXT],
      [`--badge-${tone}`, PANEL, SHAPE],
    ]
  ),
  ...["1", "2", "3", "5", "other"].map((n): [string, string, number] => [
    `--chart-${n}`,
    PANEL,
    SHAPE,
  ]),
];

describe("the Marketing look", () => {
  it.each(PAIRS)("%s on %s is at least %s:1", (on, under, least) => {
    expect(ratio(on, under)).toBeGreaterThanOrEqual(least);
  });

  it("comes after the admin theme, whose weight it shares, so it wins on its own pages", () => {
    expect(css.indexOf(MARKETING)).toBeGreaterThan(css.indexOf("html:has([data-admin-theme])"));
  });

  it("is marked by the marketing layout alone", () => {
    expect(read("./(protected)/admin/marketing/layout.tsx")).toContain("data-marketing-theme");
    expect(read("./(protected)/admin/layout.tsx")).not.toContain("data-marketing-theme");
  });

  it("changes nothing elsewhere: a role only it sets falls back to what the part wore before", () => {
    const own = [...look.keys()].filter((name) => !root.has(name) && !admin.has(name));
    expect(own).toContain("--control");
    for (const name of own) {
      expect(css, name).toMatch(new RegExp(`--color-[\\w-]+: var\\(${name}, [^;]+\\);`));
    }
  });
});
