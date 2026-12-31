import { afterEach, describe, expect, it, vi } from "vitest";

const checkBotId = vi.hoisted(() => vi.fn());
vi.mock("botid/server", () => ({ checkBotId }));

const { sentByBot } = await import("./bot-check");

afterEach(() => {
  vi.unstubAllEnvs();
  checkBotId.mockReset();
});

describe("sentByBot", () => {
  it("checks nothing off Vercel, where BotID can't answer", async () => {
    vi.stubEnv("VERCEL", "");
    expect(await sentByBot()).toBe(false);
    expect(checkBotId).not.toHaveBeenCalled();
  });

  it("on Vercel, gives BotID's answer", async () => {
    vi.stubEnv("VERCEL", "1");
    checkBotId.mockResolvedValueOnce({ isBot: true });
    expect(await sentByBot()).toBe(true);
    checkBotId.mockResolvedValueOnce({ isBot: false });
    expect(await sentByBot()).toBe(false);
  });

  it("says so in the log when Vercel let the request past by a bypass", async () => {
    vi.stubEnv("VERCEL", "1");
    const logged = vi.spyOn(console, "info").mockImplementation(() => {});
    checkBotId.mockResolvedValueOnce({ isBot: false, bypassed: true });
    expect(await sentByBot()).toBe(false);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("lets the request go on when BotID can't answer", async () => {
    vi.stubEnv("VERCEL", "1");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    checkBotId.mockRejectedValueOnce(new Error("no token"));
    expect(await sentByBot()).toBe(false);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });
});
