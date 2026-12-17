// Tests read the same fallback messages the app shows (instrumentation.ts
// registers them for the server, instrumentation-client.ts for the browser).
import { registerFallbackMessages } from "@/shared/lib/validation/fallback-messages";

registerFallbackMessages();
