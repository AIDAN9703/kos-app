// Runs in the browser before the page becomes interactive (Next.js loads this
// file first). The server's side is instrumentation.ts.
import { registerFallbackMessages } from "@/shared/lib/validation/fallback-messages";

registerFallbackMessages();
