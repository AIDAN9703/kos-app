import { afterEach, describe, expect, it, vi } from "vitest";
import { saveList } from "./save-list";

const HREF = "/admin/marketing/mailing-list/export?search=robin";

afterEach(() => {
  vi.unstubAllGlobals();
});

const answers = (response: Partial<Response> | Error) => {
  const fetch = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("saveList", () => {
  it("says a refusal in the server's words, and saves nothing", async () => {
    const fetch = answers(new Response("That's more than 15,000 people.", { status: 400 }));
    expect(await saveList(HREF)).toEqual({ ok: false, error: "That's more than 15,000 people." });
    expect(fetch).toHaveBeenCalledWith(HREF, { cache: "no-store", redirect: "manual" });
  });

  it("never shows an error page's markup", async () => {
    answers(new Response(`<html>${"x".repeat(400)}</html>`, { status: 500 }));
    expect(await saveList(HREF)).toEqual({ ok: false, error: "Something went wrong. Try again." });
  });

  it("says when the session has expired rather than saving the sign-in page", async () => {
    answers({ type: "opaqueredirect", ok: false });
    expect(await saveList(HREF)).toMatchObject({
      ok: false,
      error: expect.stringContaining("session has expired"),
    });
  });

  it("says when the server can't be reached", async () => {
    answers(new TypeError("fetch failed"));
    expect(await saveList(HREF)).toMatchObject({
      ok: false,
      error: expect.stringContaining("reach the server"),
    });
  });
});
