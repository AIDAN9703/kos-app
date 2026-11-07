import { renewLive } from "@/features/chat/chat.data";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

export const dynamic = "force-dynamic";

/** A sealed query is a bearer token for one person's rows: never kept by a cache. */
const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * POST /api/chat/live { userId, feed }
 * Renews a page's live query before its sealed copy runs out (a minute).
 * A Route Handler, not a server action: Next runs actions one at a time, so a
 * renewal would wait behind a send. The door checks the session again on
 * every renewal: 401 when it isn't the person the page was loaded for.
 */
export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    return Response.json(await renewLive(body), { headers: NO_STORE });
  } catch (error) {
    return apiErrorFrom(error, "Couldn't renew live updates");
  }
}
