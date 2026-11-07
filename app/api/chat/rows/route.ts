import { readFeed } from "@/features/chat/chat.data";
import { apiErrorFrom, apiSuccess } from "@/shared/lib/utils/api-helpers";

export const dynamic = "force-dynamic";

/**
 * POST /api/chat/rows { userId, feed }
 * Where Realtime is off, an open thread, inbox or unread count reads its
 * rows again every few seconds (Live.tsx), and only those: the rest of the
 * page isn't read again. The door checks the session and the rule on every
 * read: 401 when it isn't the person the page was loaded for. A Route
 * Handler, not a server action, so a read never waits behind a send.
 */
export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const response = apiSuccess(await readFeed(body));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return apiErrorFrom(error, "Couldn't read the messages");
  }
}
