/**
 * Runs once when a server starts, before it takes a request (Next.js calls
 * `register`). The browser's side is instrumentation-client.ts.
 */
export async function register() {
  const { registerFallbackMessages } = await import("@/shared/lib/validation/fallback-messages");
  registerFallbackMessages();
}
