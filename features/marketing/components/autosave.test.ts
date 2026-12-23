import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_A_DRAFT } from "@/features/marketing/domain/campaign-words";
import {
  Autosave,
  DRAFT_SAVE_FALLBACK,
  NOT_SAVED_YET,
  SAVED,
  retryDelay,
  saveAnswerOf,
  sentMeanwhile,
  unsavedWords,
  type AutosaveState,
  type SaveAnswer,
} from "./autosave";

interface Call {
  value: string;
  answer: (a: SaveAnswer) => void;
}

/** An autosave whose saves wait until the test answers them, one by one. */
function harness() {
  const calls: Call[] = [];
  const states: AutosaveState[] = [];
  const save = vi.fn(
    (value: string) =>
      new Promise<SaveAnswer>((resolve) => {
        calls.push({ value, answer: resolve });
      })
  );
  const autosave = new Autosave<string>("", save, (s) => states.push(s), 900);
  return { autosave, calls, states, save };
}

const OK: SaveAnswer = { ok: true };
const FAILED: SaveAnswer = { ok: false, retry: true, error: null };
const BAD_LINK: SaveAnswer = {
  ok: false,
  retry: false,
  error: "Links must start with https://",
  fieldErrors: { buttonUrl: ["Links must start with https://"] },
};

const BAD_LINK_STATE: AutosaveState = {
  phase: "refused",
  error: "Links must start with https://",
  fieldErrors: { buttonUrl: ["Links must start with https://"] },
};

/** Runs due timers and lets every answered save finish. */
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Autosave", () => {
  it("saves the newest words a moment after the last change", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("S");
    autosave.change("Su");
    expect(autosave.state.phase).toBe("saving");
    await after(899);
    expect(save).not.toHaveBeenCalled();
    await after(1);
    expect(calls.map((c) => c.value)).toEqual(["Su"]);
    calls[0].answer(OK);
    await after(0);
    expect(autosave.state).toEqual(SAVED);
    expect(autosave.dirty).toBe(false);
  });

  it("saves one at a time, then the words typed while the first was on its way", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("a");
    await after(900);
    autosave.change("ab");
    await after(900);
    // The second save waits for the first.
    expect(save).toHaveBeenCalledTimes(1);
    calls[0].answer(OK);
    await after(0);
    // The first landed, but "ab" isn't saved yet: never "Saved" too soon.
    expect(autosave.state.phase).toBe("saving");
    expect(calls.map((c) => c.value)).toEqual(["a", "ab"]);
    calls[1].answer(OK);
    await after(0);
    expect(autosave.state).toEqual(SAVED);
  });

  it("tries a failed save again, sooner at first, until it lands", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("a");
    await after(900);
    calls[0].answer(FAILED);
    await after(0);
    expect(autosave.state.phase).toBe("retrying");
    expect(autosave.dirty).toBe(true);
    await after(1999);
    expect(save).toHaveBeenCalledTimes(1);
    await after(1);
    expect(calls.map((c) => c.value)).toEqual(["a", "a"]);
    calls[1].answer(FAILED);
    await after(3999);
    expect(save).toHaveBeenCalledTimes(2);
    await after(1);
    expect(save).toHaveBeenCalledTimes(3);
    calls[2].answer(OK);
    await after(0);
    expect(autosave.state).toEqual(SAVED);
    await after(60_000);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("keeps saying it couldn't save while more is typed, until a save works", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("a");
    await after(900);
    calls[0].answer(FAILED);
    await after(0);
    autosave.change("ab");
    expect(autosave.state.phase).toBe("retrying");
    // The change's own save comes before the retry's.
    await after(900);
    expect(calls.map((c) => c.value)).toEqual(["a", "ab"]);
    expect(autosave.state.phase).toBe("retrying");
    calls[1].answer(OK);
    await after(0);
    expect(autosave.state).toEqual(SAVED);
    // The retry that was due is gone.
    await after(60_000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("doesn't repeat a save the server refused, and the next change saves again", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("http://x");
    await after(900);
    calls[0].answer(BAD_LINK);
    await after(0);
    expect(autosave.state).toEqual({
      phase: "refused",
      error: "Links must start with https://",
      fieldErrors: { buttonUrl: ["Links must start with https://"] },
    });
    await after(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    autosave.change("https://x");
    // Still not saved: the refusal stays on screen until a save works.
    expect(autosave.state.phase).toBe("refused");
    await after(900);
    calls[1].answer(OK);
    await after(0);
    expect(autosave.state).toEqual(SAVED);
  });

  it("counts a save that threw (the network) as one to try again", async () => {
    const autosave = new Autosave<string>("", () => Promise.reject(new Error("offline")));
    autosave.change("a");
    await expect(autosave.flush()).resolves.toBe(false);
    expect(autosave.state).toEqual({ phase: "retrying", error: null, fieldErrors: null });
    autosave.leave();
  });

  it("flushes now, and keeps saving while changes keep coming", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("a");
    const flushed = autosave.flush();
    expect(save).toHaveBeenCalledTimes(1);
    autosave.change("ab");
    calls[0].answer(OK);
    await after(0);
    expect(calls.map((c) => c.value)).toEqual(["a", "ab"]);
    calls[1].answer(OK);
    await expect(flushed).resolves.toBe(true);
    // The change's own timer finds nothing left to save.
    await after(900);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("flushes nothing when everything is saved, and says when a flush failed", async () => {
    const { autosave, calls, save } = harness();
    await expect(autosave.flush()).resolves.toBe(true);
    expect(save).not.toHaveBeenCalled();
    autosave.change("a");
    const flushed = autosave.flush();
    calls[0].answer(FAILED);
    await expect(flushed).resolves.toBe(false);
    // It still tries again on its own.
    await after(2000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("waits for a save on its way before saying a flush is done", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("a");
    await after(900);
    let done = false;
    void autosave.flush().then(() => (done = true));
    await after(0);
    expect(done).toBe(false);
    calls[0].answer(OK);
    await after(0);
    expect(done).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("saves once more on leaving, and tries nothing after", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("a");
    const left = autosave.leave();
    expect(save).toHaveBeenCalledTimes(1);
    calls[0].answer(FAILED);
    await expect(left).resolves.toBe(false);
    await after(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    autosave.change("ab");
    await after(60_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("works again when the editor opens again (React's second mount)", async () => {
    const { autosave, save } = harness();
    await expect(autosave.leave()).resolves.toBe(true);
    autosave.open();
    autosave.change("a");
    await after(900);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("forgets everything when the draft is deleted", async () => {
    const { autosave, save, states } = harness();
    autosave.change("a");
    autosave.discard();
    expect(autosave.dirty).toBe(false);
    expect(autosave.state).toEqual(SAVED);
    await after(60_000);
    await expect(autosave.leave()).resolves.toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(states.at(-1)).toEqual(SAVED);
  });

  it("tells the screen only when the state changes", async () => {
    const { autosave, calls, states } = harness();
    autosave.change("a");
    autosave.change("ab");
    await after(900);
    calls[0].answer(OK);
    await after(0);
    expect(states.map((s) => s.phase)).toEqual(["saving", "saved"]);
  });
});

describe("retryDelay", () => {
  it("doubles from 2 seconds, then waits 30 seconds", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual([
      2000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
  });
});

describe("saveAnswerOf", () => {
  it("is ok when the action is", () => {
    expect(saveAnswerOf({ success: true, data: null })).toEqual({ ok: true });
  });

  it("holds a refusal that names fields, without trying it again", () => {
    expect(
      saveAnswerOf({
        success: false,
        error: "Links must start with https://",
        fieldErrors: { buttonUrl: ["Links must start with https://"] },
      })
    ).toEqual(BAD_LINK);
  });

  it("tries again after the generic failure, or no answer", () => {
    expect(saveAnswerOf({ success: false, error: DRAFT_SAVE_FALLBACK })).toEqual(FAILED);
    expect(saveAnswerOf({ success: false })).toEqual(FAILED);
  });

  it("keeps any other reason the server gave, without trying again", () => {
    expect(
      saveAnswerOf({ success: false, error: "This campaign has already been sent or scheduled." })
    ).toEqual({
      ok: false,
      retry: false,
      error: "This campaign has already been sent or scheduled.",
      fieldErrors: null,
    });
  });
});

describe("unsavedWords", () => {
  it("asks for a fix when the refusal names a field, since waiting won't help", () => {
    expect(
      unsavedWords({
        phase: "refused",
        error: "Links must start with https://",
        fieldErrors: { buttonUrl: ["Links must start with https://"] },
      })
    ).toBe("Fix this first: Links must start with https://");
    // The image has no input to jump to, but it is still something in the form to change.
    expect(
      unsavedWords({
        phase: "refused",
        error: "Images must start with https://",
        fieldErrors: { imageUrl: ["Images must start with https://"] },
      })
    ).toBe("Fix this first: Images must start with https://");
  });

  it("asks for no fix when nothing in the form can help: the reason, then reload", () => {
    expect(unsavedWords({ phase: "refused", error: NOT_A_DRAFT, fieldErrors: null })).toBe(
      "This campaign has already been sent or scheduled. Reload the page."
    );
    expect(unsavedWords({ phase: "refused", error: "Not allowed", fieldErrors: {} })).toBe(
      "Not allowed. Reload the page."
    );
  });

  it("says to try again in a moment while a save is on its way or being retried", () => {
    expect(unsavedWords({ phase: "retrying", error: null, fieldErrors: null })).toBe(NOT_SAVED_YET);
    expect(unsavedWords({ phase: "saving", error: null, fieldErrors: null })).toBe(NOT_SAVED_YET);
    expect(NOT_SAVED_YET).toMatch(/Try again in a moment/);
  });
});

describe("sentMeanwhile", () => {
  it("is the refusal of a campaign sent or scheduled since the editor opened", () => {
    expect(sentMeanwhile({ phase: "refused", error: NOT_A_DRAFT, fieldErrors: null })).toBe(true);
    expect(sentMeanwhile(BAD_LINK_STATE)).toBe(false);
    expect(sentMeanwhile({ phase: "retrying", error: NOT_A_DRAFT, fieldErrors: null })).toBe(false);
    expect(sentMeanwhile(SAVED)).toBe(false);
  });

  it("once copied, nothing more is tried, so leaving doesn't say the change was lost", async () => {
    const { autosave, calls, save } = harness();
    autosave.change("late words");
    const flushed = autosave.flush();
    calls[0].answer({ ok: false, retry: false, error: NOT_A_DRAFT, fieldErrors: null });
    await expect(flushed).resolves.toBe(false);
    expect(sentMeanwhile(autosave.state)).toBe(true);
    // Duplicate's afterCopy.
    autosave.discard();
    await expect(autosave.leave()).resolves.toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("matches what saveCampaignDraft refuses with", () => {
    expect(saveAnswerOf({ success: false, error: NOT_A_DRAFT })).toEqual({
      ok: false,
      retry: false,
      error: NOT_A_DRAFT,
      fieldErrors: null,
    });
  });
});
