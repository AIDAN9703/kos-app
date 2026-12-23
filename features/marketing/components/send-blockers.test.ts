import { describe, expect, it } from "vitest";
import {
  campaignProblem,
  emptyAudienceProblem,
  pendingProblem,
} from "@/features/marketing/domain/campaign-rules";
import { NEEDS_SUPER_ADMIN, inputFor, sendBlockers, type SendBlocker } from "./send-blockers";

const READY = {
  subject: "Summer on the water",
  heading: "Your charter is waiting",
  body: "Hi {{first_name}}",
  buttonLabel: null,
  buttonUrl: null,
};

const blockers = (o: Partial<Parameters<typeof sendBlockers>[0]> = {}) =>
  sendBlockers({
    fields: READY,
    mailingAddress: "1 Harbor Way, Miami, FL 33101",
    canEditAddress: false,
    pendingUnsubscribes: 0,
    recipients: 12,
    refused: null,
    ...o,
  });

const fieldsOf = (list: SendBlocker[]) =>
  list.flatMap((b) => (b.kind === "field" ? [[b.field, b.fix]] : []));

describe("sendBlockers", () => {
  it("has nothing to say for a campaign that's ready", () => {
    expect(blockers()).toEqual([]);
  });

  it("asks whoever may change settings to type the address in", () => {
    const [b] = blockers({ mailingAddress: null, canEditAddress: true });
    expect(b).toMatchObject({ kind: "address", canFix: true });
    expect(b.message).toMatch(/mailing address/);
  });

  it("tells anyone else that a super admin adds it", () => {
    expect(blockers({ mailingAddress: "  ", canEditAddress: false })).toEqual([
      { kind: "address", canFix: false, message: NEEDS_SUPER_ADMIN },
    ]);
    expect(NEEDS_SUPER_ADMIN).toBe("A super admin needs to add the mailing address.");
  });

  it("jumps to the subject, the message and the button's missing half", () => {
    expect(fieldsOf(blockers({ fields: { ...READY, subject: " " } }))).toEqual([
      ["subject", "Add subject"],
    ]);
    expect(fieldsOf(blockers({ fields: { ...READY, heading: "", body: " " } }))).toEqual([
      ["body", "Write it"],
    ]);
    expect(fieldsOf(blockers({ fields: { ...READY, buttonLabel: "Book" } }))).toEqual([
      ["button-url", "Add link"],
    ]);
    expect(
      fieldsOf(blockers({ fields: { ...READY, buttonUrl: "https://www.kosyachts.com" } }))
    ).toEqual([["button-label", "Add label"]]);
  });

  it("offers Sync for unsubscribes still waiting", () => {
    expect(blockers({ pendingUnsubscribes: 1 })).toEqual([
      {
        kind: "sync",
        message:
          "1 unsubscribe is waiting to sync. Sync first, so nobody who unsubscribed gets this.",
      },
    ]);
    expect(blockers({ pendingUnsubscribes: 1200 })[0].message).toMatch(
      /^1,200 unsubscribes are waiting/
    );
  });

  it("sends an empty list back to the list picker", () => {
    expect(fieldsOf(blockers({ recipients: 0 }))).toEqual([["audience", "Pick a list"]]);
    expect(blockers({ recipients: 0 })[0].message).toBe(emptyAudienceProblem(false));
  });

  it("off the live site, says only test addresses get campaigns", () => {
    const [b] = blockers({ recipients: 0, testAddressesOnly: true });
    expect(b).toMatchObject({ kind: "field", field: "audience", fix: "Pick a list" });
    expect(b.message).toBe(emptyAudienceProblem(true));
    expect(b.message).toMatch(/test addresses/);
  });

  it("says a waiting unsubscribe in the send flow's own words", () => {
    expect(blockers({ pendingUnsubscribes: 3 })[0].message).toBe(pendingProblem(3));
  });

  it("holds a send while the server refuses the words on screen, pointing at the field", () => {
    const list = blockers({
      refused: {
        error: "Links must start with https://",
        fieldErrors: { buttonUrl: ["Links must start with https://"] },
      },
    });
    expect(list).toEqual([
      {
        kind: "field",
        field: "button-url",
        fix: "Fix it",
        message: "Not saved: Links must start with https://",
      },
    ]);
  });

  it("names no field for a refusal it can't point at", () => {
    const [b] = blockers({
      refused: { error: "This campaign has already been sent or scheduled.", fieldErrors: null },
    });
    expect(b).toMatchObject({ kind: "field", field: null });
    const [image] = blockers({
      refused: { error: "Links must start with https://", fieldErrors: { imageUrl: ["x"] } },
    });
    expect(image).toMatchObject({ kind: "field", field: null });
  });

  it("lists every blocker at once, the address first", () => {
    const list = blockers({
      fields: { ...READY, subject: "", buttonLabel: "Book" },
      mailingAddress: null,
      pendingUnsubscribes: 2,
      recipients: 0,
    });
    expect(list.map((b) => (b.kind === "field" ? b.field : b.kind))).toEqual([
      "address",
      "subject",
      "button-url",
      "sync",
      "audience",
    ]);
  });

  it("says the content problems the send flow checks, in its order and words", () => {
    const cases = [
      READY,
      { ...READY, subject: "" },
      { ...READY, heading: "", body: "" },
      { ...READY, subject: "", heading: "", body: "" },
      { ...READY, buttonLabel: "Book" },
      { ...READY, buttonUrl: "https://www.kosyachts.com" },
      { ...READY, subject: "", buttonUrl: "https://www.kosyachts.com" },
      { ...READY, heading: "", body: "Only a body" },
    ];
    for (const fields of cases) {
      const first = blockers({ fields }).find((b) => b.kind === "field");
      expect(first?.message ?? null).toBe(campaignProblem(fields, "1 Harbor Way"));
    }
  });
});

describe("inputFor", () => {
  it("maps the draft's fields to the editor's inputs", () => {
    expect(inputFor("buttonUrl")).toBe("button-url");
    expect(inputFor("previewText")).toBe("preview");
    expect(inputFor("name")).toBe("campaign-name");
    expect(inputFor("imageUrl")).toBeNull();
    expect(inputFor("toString")).toBeNull();
  });
});
