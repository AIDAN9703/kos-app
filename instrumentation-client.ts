// Runs in the browser before the page becomes interactive (Next.js loads this
// file first). The server's side is instrumentation.ts.
import { initBotId } from "botid/client/core";

import { CODE_SEND_URL_PATH } from "@/shared/lib/auth/code-send";
import { registerFallbackMessages } from "@/shared/lib/validation/fallback-messages";

registerFallbackMessages();

// Asking for an emailed code carries Vercel BotID's proof that a browser on
// one of our pages sent it; the server refuses one without it
// (shared/lib/auth/bot-check.ts). Only on Vercel, which serves BotID's
// script: a production build run anywhere else would wait for a script that
// isn't there, and no code could be asked for. (`next dev` never starts it.)
if (process.env.NEXT_PUBLIC_ON_VERCEL) {
  initBotId({ protect: [{ path: CODE_SEND_URL_PATH, method: "POST" }] });
}
