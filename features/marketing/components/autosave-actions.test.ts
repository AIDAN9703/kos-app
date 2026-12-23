import { afterEach, describe, expect, it, vi } from "vitest";

// The action's own layer, faked: the test is about what the action answers.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/marketing/marketing.data", () => ({ saveCampaignDraft: vi.fn() }));

import * as data from "@/features/marketing/marketing.data";
import { saveCampaignDraft } from "@/features/marketing/marketing.actions";
import { ConflictError, InvalidFields } from "@/shared/lib/errors";
import { DRAFT_SAVE_FALLBACK, saveAnswerOf } from "./autosave";

const ID = "6f1d2c3b-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const DRAFT = {
  name: "",
  subject: "Summer",
  previewText: "",
  heading: "",
  body: "Hi",
  imageUrl: "",
  buttonLabel: "",
  buttonUrl: "",
  audience: "ALL",
  offerId: null,
};

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * The editor tries a save again only when saveCampaignDraft answers its
 * generic failure (autosave.ts's DRAFT_SAVE_FALLBACK). These hold the two
 * together: an unexpected failure is tried again, the server's own reasons
 * are not.
 */
describe("saveCampaignDraft's answers, as the autosave reads them", () => {
  it("answers the generic failure for anything unexpected, which is tried again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(data.saveCampaignDraft).mockRejectedValueOnce(new Error("connection reset"));
    const res = await saveCampaignDraft(ID, DRAFT);
    expect(res).toEqual({ success: false, error: DRAFT_SAVE_FALLBACK });
    expect(saveAnswerOf(res)).toEqual({ ok: false, retry: true, error: null });
  });

  it("names the field it refused, which isn't tried again", async () => {
    vi.mocked(data.saveCampaignDraft).mockRejectedValueOnce(
      new InvalidFields(
        { buttonUrl: ["Links must start with https://"] },
        "Links must start with https://"
      )
    );
    const answer = saveAnswerOf(await saveCampaignDraft(ID, DRAFT));
    expect(answer).toEqual({
      ok: false,
      retry: false,
      error: "Links must start with https://",
      fieldErrors: { buttonUrl: ["Links must start with https://"] },
    });
  });

  it("keeps a rule's own words, which aren't tried again", async () => {
    vi.mocked(data.saveCampaignDraft).mockRejectedValueOnce(
      new ConflictError("This campaign has already been sent or scheduled.")
    );
    expect(saveAnswerOf(await saveCampaignDraft(ID, DRAFT))).toEqual({
      ok: false,
      retry: false,
      error: "This campaign has already been sent or scheduled.",
      fieldErrors: null,
    });
  });

  it("is ok when the draft saved", async () => {
    vi.mocked(data.saveCampaignDraft).mockResolvedValueOnce(undefined);
    expect(saveAnswerOf(await saveCampaignDraft(ID, DRAFT))).toEqual({ ok: true });
  });
});
