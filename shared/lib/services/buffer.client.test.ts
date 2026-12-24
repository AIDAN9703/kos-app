import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Client from "./buffer.client";

/** The Buffer client against a fake Buffer: what each answer means, above all to createPost. */

const fetchMock = vi.fn<typeof fetch>();
let buffer: typeof Client;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const data = (value: unknown) => json({ data: value });
const errors = (...codes: (string | null)[]) =>
  json({ data: null, errors: codes.map((code) => ({ message: "x", extensions: { code } })) });

const sent = (call = 0) => {
  const [url, init] = fetchMock.mock.calls[call];
  return {
    url,
    headers: init?.headers as Record<string, string>,
    body: JSON.parse(String(init?.body)) as { query: string; variables: { input: object } },
  };
};

const POST = {
  id: "post-1",
  channelId: "ig-1",
  text: "Golden hour",
  status: "scheduled",
  dueAt: "2026-12-30T23:00:00.000Z",
  sentAt: null,
  error: null,
};
const INPUT = {
  channelId: "ig-1",
  service: "instagram",
  text: "Golden hour",
  dueAt: new Date("2026-12-30T23:00:00Z"),
  imageId: "asset-1",
};

beforeEach(async () => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("BUFFER_API_KEY", "test-key");
  vi.stubEnv("BUFFER_ORGANIZATION_ID", "org-1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  // It remembers the organization it found.
  vi.resetModules();
  buffer = await import("./buffer.client");
});

afterEach(() => {
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createPost", () => {
  it("asks for one photo post, published by itself at its time", async () => {
    fetchMock.mockResolvedValue(data({ createPost: { post: POST } }));
    const created = await buffer.createPost(INPUT);
    expect(created).toEqual({
      result: "CREATED",
      post: { ...POST, dueAt: new Date(POST.dueAt), sentAt: null, error: null },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent().url).toBe("https://api.buffer.com");
    expect(sent().headers.Authorization).toBe("Bearer test-key");
    expect(sent().body.variables.input).toEqual({
      channelId: "ig-1",
      text: "Golden hour",
      schedulingType: "automatic",
      mode: "customScheduled",
      dueAt: "2026-12-30T23:00:00.000Z",
      assets: [{ image: { id: "asset-1" } }],
      metadata: { instagram: { type: "post", shouldShareToFeed: true } },
    });
  });

  it.each([
    ["facebook", { facebook: { type: "post" } }],
    ["tiktok", undefined],
  ])("sends what %s needs", async (service, metadata) => {
    fetchMock.mockResolvedValue(data({ createPost: { post: POST } }));
    await buffer.createPost({ ...INPUT, service });
    expect(sent().body.variables.input).toHaveProperty("schedulingType", "automatic");
    expect((sent().body.variables.input as { metadata?: object }).metadata).toEqual(metadata);
  });

  it("was made when Buffer returns the post, whatever else it says", async () => {
    fetchMock.mockResolvedValue(
      json({
        data: { createPost: { post: POST } },
        errors: [{ message: "x", extensions: { code: "NOT_FOUND" } }],
      })
    );
    expect((await buffer.createPost(INPUT)).result).toBe("CREATED");
  });

  it.each(["InvalidInputError", "LimitReachedError", "NotFoundError", "UnauthorizedError"])(
    "was refused with a typed %s",
    async (__typename) => {
      fetchMock.mockResolvedValue(
        data({ createPost: { __typename, message: "Text is too long" } })
      );
      expect(await buffer.createPost(INPUT)).toEqual({
        result: "REFUSED",
        why: "Text is too long",
      });
    }
  );

  it.each(["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND", "RATE_LIMIT_EXCEEDED"])(
    "was refused with the code %s",
    async (code) => {
      fetchMock.mockResolvedValue(errors(code));
      expect((await buffer.createPost(INPUT)).result).toBe("REFUSED");
    }
  );

  it.each([401, 429])("was refused with HTTP %i, readable or not", async (status) => {
    fetchMock.mockResolvedValue(new Response("nope", { status }));
    expect((await buffer.createPost(INPUT)).result).toBe("REFUSED");
  });

  it.each<[string, () => Promise<Response>]>([
    ["no answer in time", () => Promise.reject(new DOMException("slow", "TimeoutError"))],
    ["a dropped connection", () => Promise.reject(new TypeError("fetch failed"))],
    ["an unreadable answer", async () => new Response("<html>", { status: 200 })],
    ["a server error", async () => json({}, 500)],
    ["an empty answer", async () => data({ createPost: null })],
    ["UNEXPECTED", async () => errors("UNEXPECTED")],
    ["an error without a code", async () => errors(null)],
    ["a refusal beside another error", async () => errors("NOT_FOUND", "UNEXPECTED")],
    [
      "a typed UnexpectedError",
      async () => data({ createPost: { __typename: "UnexpectedError", message: "x" } }),
    ],
    [
      "a typed RestProxyError",
      async () => data({ createPost: { __typename: "RestProxyError", message: "x" } }),
    ],
  ])("may have been made after %s, and isn't asked for twice", async (_, answer) => {
    fetchMock.mockImplementation(answer);
    expect(await buffer.createPost(INPUT)).toEqual({ result: "UNKNOWN" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("logs no key and no caption", async () => {
    const log = vi.mocked(console.error);
    fetchMock.mockResolvedValue(errors("UNEXPECTED"));
    await buffer.createPost(INPUT);
    expect(log).toHaveBeenCalled();
    expect(log.mock.calls.flat().join(" ")).not.toMatch(/test-key|Golden hour/);
  });
});

describe("the organization", () => {
  const channels = data({ channels: [] });

  it("is the only one the key sees, asked for once", async () => {
    vi.stubEnv("BUFFER_ORGANIZATION_ID", "");
    fetchMock
      .mockResolvedValueOnce(data({ account: { organizations: [{ id: "org-9" }] } }))
      .mockImplementation(async () => channels.clone());
    await buffer.getChannels();
    await buffer.getChannels();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sent(2).body.variables.input).toEqual({ organizationId: "org-9" });
  });

  it.each([[[]], [[{ id: "a" }, { id: "b" }]]])("has to be set when it isn't", async (list) => {
    vi.stubEnv("BUFFER_ORGANIZATION_ID", "");
    fetchMock.mockResolvedValue(data({ account: { organizations: list } }));
    await expect(buffer.getChannels()).rejects.toThrow("Buffer isn't set up correctly.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("getChannels", () => {
  const channel = {
    id: "ig-1",
    service: "instagram",
    name: "exampleyachts",
    displayName: "Example Yachts",
    isDisconnected: false,
    isLocked: true,
    isQueuePaused: false,
  };

  it("names an account so two can be told apart", async () => {
    fetchMock.mockResolvedValue(
      data({ channels: [channel, { ...channel, id: "ig-2", displayName: null }] })
    );
    expect(await buffer.getChannels()).toEqual([
      {
        id: "ig-1",
        service: "instagram",
        name: "Example Yachts (exampleyachts)",
        disconnected: false,
        locked: true,
        paused: false,
      },
      expect.objectContaining({ id: "ig-2", name: "exampleyachts" }),
    ]);
  });

  it("fails in words the team can read", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 401));
    await expect(buffer.getChannels()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      message: "Buffer rejected the API key.",
    });
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(buffer.getChannels()).rejects.toMatchObject({
      code: null,
      message: "Buffer isn't responding. Try again in a few minutes.",
    });
  });
});

describe("uploadImage", () => {
  const image = { url: "https://example.com/bow.jpg", filename: "post.jpg" };
  const asset = (status: string) =>
    data({ assets: { edges: [{ node: { id: "asset-1", status } }] } });

  it("gives Buffer the address, and returns the image's id", async () => {
    fetchMock.mockResolvedValue(json({ id: "asset-1", status: "ready" }));
    expect(await buffer.uploadImage(image)).toBe("asset-1");
    expect(sent().url).toBe("https://uploads.buffer.com/uploads/url");
    expect(sent().body).toEqual({
      url: image.url,
      metadata: { filename: "post.jpg", organizationId: "org-1" },
    });
  });

  it("asks again after 5 and 10 seconds while it's processing, then gives up", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({ id: "asset-1", status: "processing" }, 202))
      .mockImplementation(async () => asset("processing"));
    const upload = expect(buffer.uploadImage(image)).rejects.toThrow("still processing the image");
    await vi.advanceTimersByTimeAsync(15_000);
    await upload;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("takes one that's ready by the first look", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({ id: "asset-1", status: "processing" }, 202))
      .mockResolvedValueOnce(asset("ready"));
    const upload = buffer.uploadImage(image);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await upload).toBe("asset-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [413, "The image is too large for Buffer."],
    [415, "Buffer can't read this image. Use a JPG or PNG."],
    [502, "Buffer isn't responding. Try again in a few minutes."],
  ])("says why with HTTP %i", async (status, message) => {
    fetchMock.mockResolvedValue(json({}, status));
    await expect(buffer.uploadImage(image)).rejects.toThrow(message);
  });
});

describe("reading posts", () => {
  it("has none once it's deleted there, and says when it can't tell", async () => {
    fetchMock.mockResolvedValueOnce(data({ post: POST }));
    expect(await buffer.getPost("post-1")).toMatchObject({ id: "post-1", status: "scheduled" });
    fetchMock.mockResolvedValueOnce(errors("NOT_FOUND"));
    expect(await buffer.getPost("post-1")).toBeNull();
    fetchMock.mockResolvedValueOnce(errors("UNEXPECTED"));
    await expect(buffer.getPost("post-1")).rejects.toBeInstanceOf(buffer.BufferError);
  });

  const page = (id: string, endCursor: string | null) =>
    data({
      posts: {
        edges: [{ node: { ...POST, id } }],
        pageInfo: { hasNextPage: endCursor !== null, endCursor },
      },
    });

  it("reads every page of a list", async () => {
    fetchMock.mockResolvedValueOnce(page("a", "next")).mockResolvedValueOnce(page("b", null));
    const { posts, complete } = await buffer.listPosts({ from: new Date("2026-12-24T12:00:00Z") });
    expect(posts.map((p) => p.id)).toEqual(["a", "b"]);
    expect(complete).toBe(true);
    expect(sent(1).body.variables).toMatchObject({ first: 50, after: "next" });
  });

  it("says when it stopped before the end", async () => {
    fetchMock.mockImplementation(async () => page("a", "next"));
    const { complete } = await buffer.listPosts({ from: new Date("2026-12-24T12:00:00Z") });
    expect(complete).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
