import { describe, expect, it } from "vitest";
import { DROP_GROUP, assertDropMeant, pendingThrough, type Step } from "./migrate.rules";
import { Refusal } from "./target.rules";

const step = (tag: string, txGroup: string | null = null): Step => ({ tag, txGroup });
const FILES = [
  step("0083_before"),
  step("0084_a", "rebuild"),
  step("0087_rebuild-data", "rebuild"),
  step("0088_drop-legacy", DROP_GROUP),
  step("0089_after"),
];
const PENDING = FILES.slice(1);

describe("pendingThrough", () => {
  it("is the pending files up to and including the tag", () => {
    expect(pendingThrough(FILES, PENDING, "0087_rebuild-data").map((f) => f.tag)).toEqual([
      "0084_a",
      "0087_rebuild-data",
    ]);
  });

  it("is nothing for a tag already applied", () => {
    expect(pendingThrough(FILES, PENDING, "0083_before")).toEqual([]);
  });

  it("refuses a tag that names no file, and a stop inside a tx-group", () => {
    expect(() => pendingThrough(FILES, PENDING, "0090_nope")).toThrow(/no migration is named/);
    expect(() => pendingThrough(FILES, PENDING, "0084_a")).toThrow(/stops inside tx-group rebuild/);
  });
});

describe("assertDropMeant", () => {
  const rebuildOnly = PENDING.slice(0, 2);

  it("lets a run that doesn't reach the drop through, on prod too", () => {
    for (const isProd of [true, false]) {
      expect(() =>
        assertDropMeant(rebuildOnly, { isProd, through: "0087_rebuild-data", includeDrop: false })
      ).not.toThrow();
    }
  });

  it("prod: refuses a bare run that would drop, and names the file", () => {
    expect(() =>
      assertDropMeant(PENDING, { isProd: true, through: undefined, includeDrop: false })
    ).toThrow(/This run would apply 0088_drop-legacy/);
    expect(() =>
      assertDropMeant(PENDING, { isProd: true, through: undefined, includeDrop: false })
    ).toThrow(Refusal);
  });

  it("prod: --include-drop says it is meant, with or without --through", () => {
    for (const through of [undefined, "0089_after"]) {
      expect(() =>
        assertDropMeant(PENDING, { isProd: true, through, includeDrop: true })
      ).not.toThrow();
    }
  });

  it("any database: --through past the drop needs --include-drop", () => {
    for (const isProd of [true, false]) {
      expect(() =>
        assertDropMeant(PENDING, { isProd, through: "0089_after", includeDrop: false })
      ).toThrow(/--through 0089_after would apply 0088_drop-legacy/);
    }
  });

  it("a rehearsal: a bare run on another host goes to the end", () => {
    expect(() =>
      assertDropMeant(PENDING, { isProd: false, through: undefined, includeDrop: false })
    ).not.toThrow();
  });

  it("prod, the drop already in: nothing to refuse", () => {
    expect(() =>
      assertDropMeant(PENDING.slice(3), { isProd: true, through: undefined, includeDrop: false })
    ).not.toThrow();
  });
});
