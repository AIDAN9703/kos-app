import { NextResponse, type NextRequest } from "next/server";
import { reviseIdea, runStudio, writeCaption } from "@/features/marketing/studio.data";
import { apiError, apiErrorFrom } from "@/shared/lib/utils/api-helpers";

/** The model takes up to 100 seconds a try, and an answer it can't finish is asked for once more. */
export const maxDuration = 300;

const ANSWERS = { brief: runStudio, revise: reviseIdea, caption: writeCaption };
const KINDS = Object.keys(ANSWERS) as (keyof typeof ANSWERS)[];

/**
 * POST /api/admin/marketing/ideas (marketing:send): asks Idea Studio for ideas, for one of them
 * again, or for a post's caption. The body is a StudioRequest. A refusal the person can do
 * something about is a 200 with its sentence; without access it's a 401 or 403.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const kind = KINDS.find((k) => body?.[k] !== undefined);
    if (!kind) return apiError("Unknown request.", 400);
    return NextResponse.json(await ANSWERS[kind](body?.[kind]));
  } catch (error) {
    return apiErrorFrom(error, "Idea Studio's request failed");
  }
}
