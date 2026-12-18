import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/shared/lib/auth/auth";
import { maintenanceJson, maintenanceOn } from "@/shared/lib/maintenance";

const handlers = toNextJsHandler(auth);

// The proxy never sees /api/auth, so the maintenance switch is checked here.
export async function GET(request: Request) {
  if (maintenanceOn()) return maintenanceJson();
  return handlers.GET(request);
}

export async function POST(request: Request) {
  if (maintenanceOn()) return maintenanceJson();
  return handlers.POST(request);
}
