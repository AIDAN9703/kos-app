import { afterEach, describe, expect, it, vi } from "vitest";
import { marketingIsProduction } from "./marketing.config";

afterEach(() => vi.unstubAllEnvs());

describe("marketingIsProduction", () => {
  it("is the live site only: a preview, a dev server and a laptop's production build are not", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(marketingIsProduction()).toBe(true);
    for (const env of ["preview", "development", "", "Production"]) {
      vi.stubEnv("VERCEL_ENV", env);
      vi.stubEnv("NODE_ENV", "production");
      expect(marketingIsProduction(), env).toBe(false);
    }
    vi.stubEnv("VERCEL_ENV", undefined);
    expect(marketingIsProduction()).toBe(false);
  });
});
