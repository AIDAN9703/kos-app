import { describe, expect, it, vi } from "vitest";
import type { ImportBatchInput, ImportCheckInput } from "@/features/marketing/marketing.validation";
import { checkFile, NOT_STARTED, runFile, UNREACHABLE } from "./file-run";

const people = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    email: `guest${i}@guests.test`,
    firstName: null,
    lastName: null,
  }));
const file = (n: number) => ({ mode: "ADD" as const, list: "Boat show", people: people(n) });

describe("runFile", () => {
  it("sends 5,000 people in batches, one after another, and adds up what they did", async () => {
    const sent: string[] = [];
    let open = 0;
    const send = vi.fn(async (input: ImportBatchInput) => {
      open += 1;
      expect(open).toBe(1);
      await Promise.resolve();
      open -= 1;
      sent.push(...input.people.map((p) => p.email));
      return {
        success: true,
        data: { changed: input.people.length - 11, unchanged: 10, leftOut: 1 },
      } as const;
    });
    const seen: number[] = [];
    const out = await runFile(file(5000), NOT_STARTED, send, (p) => seen.push(p.sent));
    expect(send).toHaveBeenCalledTimes(20);
    expect(send.mock.calls[0][0]).toMatchObject({ mode: "ADD", list: "Boat show" });
    expect(sent).toEqual(people(5000).map((p) => p.email));
    expect(seen.at(-1)).toBe(5000);
    expect(out).toEqual({
      progress: { sent: 5000, changed: 4780, unchanged: 200, leftOut: 20 },
      error: null,
    });
  });

  it("stops at a batch that fails, says why, and carries on from there", async () => {
    let calls = 0;
    const sent: string[] = [];
    const send = async (input: ImportBatchInput) => {
      calls += 1;
      if (calls === 2) return { success: false, error: "Something went wrong." };
      sent.push(...input.people.map((p) => p.email));
      return { success: true, data: { changed: input.people.length, unchanged: 0, leftOut: 0 } };
    };
    const first = await runFile(file(600), NOT_STARTED, send, () => {});
    expect(first).toEqual({
      progress: { sent: 250, changed: 250, unchanged: 0, leftOut: 0 },
      error: "Something went wrong.",
    });
    const second = await runFile(file(600), first.progress, send, () => {});
    expect(second).toEqual({
      progress: { sent: 600, changed: 600, unchanged: 0, leftOut: 0 },
      error: null,
    });
    expect(sent).toEqual(people(600).map((p) => p.email));
  });

  it("says when the server can't be reached", async () => {
    const out = await runFile(
      file(1),
      NOT_STARTED,
      async () => {
        throw new Error("fetch failed");
      },
      () => {}
    );
    expect(out).toEqual({ progress: NOT_STARTED, error: UNREACHABLE });
  });
});

describe("checkFile", () => {
  it("asks about every address, a big file in parts, and adds up the answers", async () => {
    const check = vi.fn(async (input: ImportCheckInput) => ({
      success: true,
      data: { unchanged: input.emails.length === 5000 ? 600 : 88, leftOut: 2 },
    }));
    expect(await checkFile(file(12_000), check)).toEqual({
      would: { unchanged: 1288, leftOut: 6 },
      error: null,
    });
    expect(check.mock.calls.map(([input]) => input.emails.length)).toEqual([5000, 5000, 2000]);
  });

  it("says why it couldn't", async () => {
    expect(
      await checkFile(file(1), async () => ({ success: false, error: "Not allowed." }))
    ).toEqual({ would: null, error: "Not allowed." });
  });
});
