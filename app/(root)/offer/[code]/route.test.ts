import { beforeEach, describe, expect, it, vi } from "vitest";

const rememberCode = vi.hoisted(() => vi.fn<(typed: string) => Promise<boolean>>());
vi.mock("@/features/offers/remembered-code", () => ({ rememberCode }));

import { GET } from "./route";

/** Where the link goes: redirect() throws the address it sends the browser to. */
async function open(code: string): Promise<string> {
  const thrown: unknown = await GET(new Request("https://example.com/offer/x"), {
    params: Promise.resolve({ code }),
  }).catch((error: unknown) => error);
  return (thrown as { digest: string }).digest.split(";")[2];
}

describe("GET /offer/[code]", () => {
  beforeEach(() => rememberCode.mockReset());

  it("remembers the code and opens the boat search", async () => {
    rememberCode.mockResolvedValue(true);
    expect(await open("holiday")).toBe("/boats/search");
    expect(rememberCode).toHaveBeenCalledWith("holiday");
  });

  it("goes to the same place for what can't be a code", async () => {
    rememberCode.mockResolvedValue(false);
    expect(await open("no such code")).toBe("/boats/search");
  });
});
