import "server-only";

import { z } from "zod";
import { UserFacingError } from "@/shared/lib/errors";

/**
 * Buffer, which publishes planned posts to KOS's social accounts (developers.buffer.com). No
 * database here, and only Buffer's error codes are logged, never a post or the key. A post Buffer
 * took can't be taken back from here, so createPost never guesses: it was created, it was refused,
 * or nobody knows.
 */

const API_URL = "https://api.buffer.com";
const UPLOAD_URL = "https://uploads.buffer.com/uploads/url";
const TIMEOUT_MS = 20_000;
/** Buffer fetches the image from its address, and answers within this, done or not. */
const UPLOAD_WAIT_SECONDS = 30;
const UPLOAD_TIMEOUT_MS = 45_000;
/** The waits before asking whether a slow image has arrived. */
const UPLOAD_POLLS_MS = [5_000, 10_000];
const PAGE_SIZE = 50;
const MAX_PAGES = 5;

const NO_ANSWER = "Buffer isn't responding. Try again in a few minutes.";

/** The codes that mean Buffer did nothing. After any other failure the post may exist. */
const REFUSALS = {
  UNAUTHORIZED: "Buffer rejected the API key.",
  FORBIDDEN: "Buffer's API key has no access to this account.",
  NOT_FOUND: "This account is no longer in Buffer.",
  RATE_LIMIT_EXCEEDED: "Buffer's request limit was reached. Try again later.",
} as const;
type Refusal = keyof typeof REFUSALS;

/** A Buffer call that failed, in words the team can read. */
export class BufferError extends UserFacingError {
  constructor(
    message: string = NO_ANSWER,
    /** Null when Buffer didn't answer, or not in a way that says why. */
    readonly code: Refusal | null = null
  ) {
    super(message);
    this.name = "BufferError";
  }
}

interface BufferChannel {
  id: string;
  /** "instagram", "facebook", "tiktok"… */
  service: string;
  name: string;
  disconnected: boolean;
  /** Over the Buffer plan's channels: nothing can be posted to it. */
  locked: boolean;
  /** Buffer publishes nothing on it until someone resumes its queue. */
  paused: boolean;
}

export interface BufferPost {
  id: string;
  channelId: string;
  text: string;
  /** draft, needs_approval, scheduled, sending, sent or error. */
  status: string;
  dueAt: Date | null;
  sentAt: Date | null;
  error: string | null;
}

type CreatedPost =
  | { result: "CREATED"; post: BufferPost }
  /** Buffer made no post, and says why. */
  | { result: "REFUSED"; why: string }
  /** It may have made one. */
  | { result: "UNKNOWN" };

const dateSchema = z
  .string()
  .nullish()
  .transform((v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v) : null));

const postSchema = z
  .object({
    id: z.string().min(1),
    channelId: z.string(),
    text: z.string().nullish(),
    status: z.string(),
    dueAt: dateSchema,
    sentAt: dateSchema,
    error: z.object({ message: z.string() }).nullish(),
  })
  .transform(
    ({ text, error, ...post }): BufferPost => ({
      ...post,
      text: text ?? "",
      error: error?.message ?? null,
    })
  );

const POST_FIELDS = "id channelId text status dueAt sentAt error { message }";

const answerSchema = z.object({
  data: z.unknown(),
  errors: z
    .array(z.object({ extensions: z.object({ code: z.string().nullish() }).nullish() }))
    .nullish(),
});

interface Answer {
  data: unknown;
  failed: boolean;
  /** Set when every failure means Buffer did nothing. */
  refusal: Refusal | null;
}

export const bufferIsSetUp = (): boolean => Boolean(process.env.BUFFER_API_KEY);

function authorization(): string {
  const key = process.env.BUFFER_API_KEY;
  if (!key) throw new BufferError("Buffer isn't connected.");
  return `Bearer ${key}`;
}

const isRefusal = (code: string | null): code is Refusal => code !== null && code in REFUSALS;

/** Buffer answers most failures with HTTP 200 and a code in `errors`; a plan's limit is a 429. */
function refusalOf(status: number, codes: (string | null)[]): Refusal | null {
  if (status === 401) return "UNAUTHORIZED";
  if (status === 429) return "RATE_LIMIT_EXCEEDED";
  const refused = codes.filter(isRefusal);
  return refused.length === codes.length ? (refused[0] ?? null) : null;
}

/** One GraphQL call. It never throws for what Buffer or the network did. */
async function ask(
  what: string,
  query: string,
  variables: Record<string, unknown>
): Promise<Answer> {
  const headers = { Authorization: authorization(), "Content-Type": "application/json" };
  let status = 0;
  let codes: (string | null)[] = [];
  let answer: z.infer<typeof answerSchema> | null = null;
  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    answer = answerSchema.parse(await response.json());
    codes = (answer.errors ?? []).map((e) => e.extensions?.code ?? null);
  } catch {
    // No answer, or one that can't be read: `status` is what there is to go by.
  }
  const failed = answer === null || codes.length > 0 || status < 200 || status > 299;
  if (failed) {
    console.error(`[buffer] ${what}: HTTP ${status || "none"}, ${codes.join(", ") || "no code"}`);
  }
  return { data: answer?.data ?? null, failed, refusal: failed ? refusalOf(status, codes) : null };
}

/** A read: what Buffer said, or a BufferError. */
async function read<T>(
  what: string,
  schema: z.ZodType<T>,
  query: string,
  variables: Record<string, unknown> = {}
): Promise<T> {
  const { data, failed, refusal } = await ask(what, query, variables);
  if (refusal) throw new BufferError(REFUSALS[refusal], refusal);
  const parsed = schema.safeParse(data);
  if (failed || !parsed.success) throw new BufferError();
  return parsed.data;
}

let onlyOrganization: string | null = null;

/** BUFFER_ORGANIZATION_ID, or the only organization the key sees. */
async function organizationId(): Promise<string> {
  const chosen = process.env.BUFFER_ORGANIZATION_ID;
  if (chosen) return chosen;
  if (onlyOrganization) return onlyOrganization;
  const { account } = await read(
    "organizations",
    z.object({ account: z.object({ organizations: z.array(z.object({ id: z.string() })) }) }),
    "query Organizations { account { organizations { id } } }"
  );
  if (account.organizations.length !== 1) {
    console.error("[buffer] The key doesn't see one organization: set BUFFER_ORGANIZATION_ID");
    throw new BufferError("Buffer isn't set up correctly.");
  }
  onlyOrganization = account.organizations[0].id;
  return onlyOrganization;
}

const channelsSchema = z.object({
  channels: z.array(
    z.object({
      id: z.string(),
      service: z.string(),
      name: z.string(),
      displayName: z.string().nullish(),
      isDisconnected: z.boolean(),
      isLocked: z.boolean(),
      isQueuePaused: z.boolean(),
    })
  ),
});

export async function getChannels(): Promise<BufferChannel[]> {
  const { channels } = await read(
    "channels",
    channelsSchema,
    `query Channels($input: ChannelsInput!) {
      channels(input: $input) {
        id service name displayName isDisconnected isLocked isQueuePaused
      }
    }`,
    { input: { organizationId: await organizationId() } }
  );
  return channels.map(({ id, service, name, displayName, ...c }) => ({
    id,
    service,
    // Two accounts can share a display name; the handle tells them apart.
    name: displayName && displayName !== name ? `${displayName} (${name})` : name,
    disconnected: c.isDisconnected,
    locked: c.isLocked,
    paused: c.isQueuePaused,
  }));
}

const assetSchema = z.object({ id: z.string().min(1), status: z.string() });

const UPLOAD_FAILURES: Record<number, string> = {
  401: REFUSALS.UNAUTHORIZED,
  403: "Buffer's API key can't upload images.",
  413: "The image is too large for Buffer.",
  415: "Buffer can't read this image. Use a JPG or PNG.",
  422: "Buffer can't read this image. Use a JPG or PNG.",
  429: REFUSALS.RATE_LIMIT_EXCEEDED,
};

/**
 * Has Buffer fetch an image from its public address, and returns the id posts take it by. The
 * file's name says what kind it is. Nothing is posted here, so every failure is a BufferError.
 */
export async function uploadImage(image: { url: string; filename: string }): Promise<string> {
  const organization = await organizationId();
  const headers = {
    Authorization: authorization(),
    "Content-Type": "application/json",
    Prefer: `wait=${UPLOAD_WAIT_SECONDS}`,
  };
  let status = 0;
  let asset: z.infer<typeof assetSchema> | null = null;
  try {
    const response = await fetch(UPLOAD_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        url: image.url,
        metadata: { filename: image.filename, organizationId: organization },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    status = response.status;
    if (response.ok) asset = assetSchema.parse(await response.json());
  } catch {
    // Said below.
  }
  if (!asset) {
    console.error(`[buffer] upload: HTTP ${status || "none"}`);
    throw new BufferError(UPLOAD_FAILURES[status]);
  }
  for (const wait of UPLOAD_POLLS_MS) {
    if (asset.status !== "processing") break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    asset = await findAsset(organization, asset.id);
  }
  if (asset.status === "ready") return asset.id;
  throw new BufferError(
    asset.status === "processing"
      ? "Buffer is still processing the image. Try again in a few minutes."
      : UPLOAD_FAILURES[422]
  );
}

async function findAsset(organization: string, id: string): Promise<z.infer<typeof assetSchema>> {
  const { assets } = await read(
    "asset",
    z.object({ assets: z.object({ edges: z.array(z.object({ node: assetSchema })) }) }),
    `query Asset($input: AssetsInput!) {
      assets(input: $input) { edges { node { id status } } }
    }`,
    { input: { organizationId: organization, ids: [id] } }
  );
  return assets.edges.find((e) => e.node.id === id)?.node ?? { id, status: "failed" };
}

/** What each network needs beside the text and the image. TikTok needs nothing for a photo. */
const METADATA: Record<string, Record<string, unknown>> = {
  instagram: { instagram: { type: "post", shouldShareToFeed: true } },
  facebook: { facebook: { type: "post" } },
};

/** These two are typed errors that don't say whether the post was made. */
const UNCLEAR_ERRORS = ["UnexpectedError", "RestProxyError"];

const createdSchema = z.object({
  createPost: z.union([
    z.object({ post: postSchema }),
    z.object({ __typename: z.string(), message: z.string() }),
  ]),
});

/** One photo post on one account, for Buffer to publish by itself at `dueAt`. */
export async function createPost(input: {
  channelId: string;
  service: string;
  text: string;
  dueAt: Date;
  imageId: string;
}): Promise<CreatedPost> {
  const { data, refusal } = await ask(
    "createPost",
    `mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        __typename
        ... on PostActionSuccess { post { ${POST_FIELDS} } }
        ... on MutationError { message }
      }
    }`,
    {
      input: {
        channelId: input.channelId,
        text: input.text,
        schedulingType: "automatic",
        mode: "customScheduled",
        dueAt: input.dueAt.toISOString(),
        assets: [{ image: { id: input.imageId } }],
        metadata: METADATA[input.service],
      },
    }
  );
  const answer = createdSchema.safeParse(data);
  if (answer.success) {
    const said = answer.data.createPost;
    if ("post" in said) return { result: "CREATED", post: said.post };
    if (!UNCLEAR_ERRORS.includes(said.__typename)) return { result: "REFUSED", why: said.message };
    return { result: "UNKNOWN" };
  }
  return refusal ? { result: "REFUSED", why: REFUSALS[refusal] } : { result: "UNKNOWN" };
}

/** A post as Buffer has it now, or null when it's gone from there. */
export async function getPost(id: string): Promise<BufferPost | null> {
  try {
    const { post } = await read(
      "post",
      z.object({ post: postSchema }),
      `query Post($input: PostInput!) { post(input: $input) { ${POST_FIELDS} } }`,
      { input: { id } }
    );
    return post;
  } catch (error) {
    if (error instanceof BufferError && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

const postsSchema = z.object({
  posts: z.object({
    edges: z.array(z.object({ node: postSchema })).nullish(),
    pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullish() }),
  }),
});

/**
 * The posts made in Buffer in this stretch of time, newest first, whatever became of them.
 * `complete` is false when there were more than it reads.
 */
export async function listPosts(made: {
  from: Date;
  to?: Date;
}): Promise<{ posts: BufferPost[]; complete: boolean }> {
  const input = {
    organizationId: await organizationId(),
    filter: { createdAt: { start: made.from.toISOString(), end: made.to?.toISOString() } },
    sort: [{ field: "createdAt", direction: "desc" }],
  };
  const posts: BufferPost[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const found: z.infer<typeof postsSchema> = await read(
      "posts",
      postsSchema,
      `query Posts($input: PostsInput!, $first: Int, $after: String) {
        posts(input: $input, first: $first, after: $after) {
          edges { node { ${POST_FIELDS} } }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { input, first: PAGE_SIZE, after }
    );
    posts.push(...(found.posts.edges ?? []).map((e) => e.node));
    if (!found.posts.pageInfo.hasNextPage) return { posts, complete: true };
    after = found.posts.pageInfo.endCursor ?? null;
    if (after === null) break;
  }
  return { posts, complete: false };
}
