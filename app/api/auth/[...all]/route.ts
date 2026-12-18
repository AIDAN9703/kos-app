import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/shared/lib/auth/auth";
import { maintenanceResponse } from "@/shared/lib/maintenance";

const handlers = toNextJsHandler(auth);

// The proxy never sees /api/auth, so the maintenance switch is asked here,
// before Better Auth reads or writes anything (sign-in and sign-up write).
export async function GET(request: Request) {
  return maintenanceResponse(request) ?? handlers.GET(request);
}

export async function POST(request: Request) {
  return maintenanceResponse(request) ?? handlers.POST(request);
}
