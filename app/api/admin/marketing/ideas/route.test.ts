import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDenied } from "@/shared/lib/errors";

/** What the ideas route answers with: always a sentence, unless there's no access. */
const m = vi.hoisted(() => ({ runStudio: vi.fn(), reviseIdea: vi.fn(), writeCaption: vi.fn() }));
vi.mock("@/features/marketing/studio.data", () => m);

const { POST } = await import("./route");

const post = (body: string) =>
  POST(new NextRequest("http://localhost/api/admin/marketing/ideas", { method: "POST", body }));

beforeEach(() => vi.resetAllMocks());

describe("POST /api/admin/marketing/ideas", () => {
  it("hands each kind of request to its own door", async () => {
    for (const [kind, door] of [
      ["brief", m.runStudio],
      ["revise", m.reviseIdea],
      ["caption", m.writeCaption],
    ] as const) {
      door.mockResolvedValue({ ok: false, message: "Select at least one channel." });
      const response = await post(JSON.stringify({ [kind]: { a: 1 } }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: false, message: "Select at least one channel." });
      expect(door).toHaveBeenCalledExactlyOnceWith({ a: 1 });
    }
  });

  it("answers 401 and 403 without access, and 400 to anything else", async () => {
    for (const status of [401, 403] as const) {
      m.runStudio.mockRejectedValueOnce(new AccessDenied("No.", status));
      expect((await post('{"brief":{}}')).status).toBe(status);
    }
    for (const body of ["", "null", "[]", '"brief"', '{"constructor":{}}']) {
      expect((await post(body)).status).toBe(400);
    }
  });
});
