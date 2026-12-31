import { checkBotId } from "botid/server";

/**
 * Whether the request being answered was sent by a program, not by a browser
 * on one of our pages: Vercel BotID's answer. The browser's side
 * (instrumentation-client.ts) adds its proof to the requests it protects, and
 * BotID reads it here; a request without one, sent straight to the address,
 * counts as a bot. Call it only for a request the browser's side protects, or
 * every real visitor is refused.
 *
 * BotID only answers on Vercel (the live site and dev.kosyachts.com), so
 * anywhere else nothing is checked. It doesn't judge a request that came by
 * one of Vercel's own bypasses. When it can't answer (an outage, a
 * setting switched off in Vercel), the request goes on: the limits per
 * address and per caller still stand, and sign-in never closes because the
 * check broke.
 */
export async function sentByBot(): Promise<boolean> {
  if (!process.env.VERCEL) return false;
  try {
    const verdict = await checkBotId();
    // Vercel's own way past its firewall (the dev site's test bypass, a bypass
    // rule): BotID doesn't judge those, and the log says so when one is used.
    if (verdict.bypassed)
      console.info("[bot-check] not judged: the request came by a Vercel bypass");
    return verdict.isBot;
  } catch (error) {
    console.error("[bot-check] BotID gave no answer, so the request goes on:", error);
    return false;
  }
}
