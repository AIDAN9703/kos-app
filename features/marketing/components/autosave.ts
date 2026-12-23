import { NOT_A_DRAFT } from "@/features/marketing/domain/campaign-words";
import type { ActionResponse } from "@/shared/lib/types/types";

/**
 * The campaign editor's saving, apart from React so it can be tested. Work
 * is never thrown away:
 * - every change is saved a moment after the last one, one save at a time,
 *   always the newest words;
 * - nothing counts as saved until the server says so, and a failure stays
 *   on screen until a save works;
 * - a save the server or the network failed is tried again, sooner at
 *   first, then every 30 seconds, for as long as the page is open;
 * - a save the server refused (a link that isn't https, a campaign sent
 *   meanwhile) isn't repeated as it is: the next change saves again;
 * - `flush` saves now (before a test, a send, a copy, when the tab is
 *   hidden), and `leave` saves once more when the editor closes.
 */

/** What one save came back with. */
export type SaveAnswer =
  | { ok: true }
  /** Refused for what it says: saving the same words again won't help. */
  | { ok: false; retry: false; error: string; fieldErrors: Record<string, string[]> | null }
  /** The server or the network failed: the same words are tried again. */
  | { ok: false; retry: true; error: string | null };

/**
 * - `saved`: the server has everything on screen.
 * - `saving`: a change is waiting for its moment, or on its way.
 * - `retrying`: a save failed and is being tried again ("Couldn't save, retrying").
 * - `refused`: the server refused the last save ("Not saved: …").
 */
export type AutosavePhase = "saved" | "saving" | "retrying" | "refused";

export interface AutosaveState {
  phase: AutosavePhase;
  /** What the server said, when it said something more than that it failed. */
  error: string | null;
  /** The fields a refused save named (campaignDraftSchema's keys). */
  fieldErrors: Record<string, string[]> | null;
}

export const SAVED: AutosaveState = { phase: "saved", error: null, fieldErrors: null };

/** How long after the last change a save starts. */
export const SAVE_DELAY_MS = 900;

/** The wait before try number `attempt` + 1: 2 s, 4 s, 8 s, 16 s, then every 30 s. */
export function retryDelay(attempt: number): number {
  return Math.min(30_000, 2_000 * 2 ** Math.max(0, attempt - 1));
}

/**
 * The words saveCampaignDraft (marketing.actions.ts) answers with when
 * something unexpected failed: worth trying again. Any other message is the
 * server's own reason, and saving the same words again won't change it.
 */
export const DRAFT_SAVE_FALLBACK = "Couldn't save the draft";

/** A save action's answer as the autosave reads it. */
export function saveAnswerOf(res: ActionResponse<unknown>): SaveAnswer {
  if (res.success) return { ok: true };
  if (res.fieldErrors && Object.keys(res.fieldErrors).length > 0) {
    return {
      ok: false,
      retry: false,
      error: res.error || "Check the highlighted fields.",
      fieldErrors: res.fieldErrors,
    };
  }
  if (!res.error || res.error === DRAFT_SAVE_FALLBACK)
    return { ok: false, retry: true, error: null };
  return { ok: false, retry: false, error: res.error, fieldErrors: null };
}

/** The words for a toast when a save before a test, a send or a copy didn't land. */
export const NOT_SAVED_YET = "The latest changes aren't saved yet. Try again in a moment.";

/**
 * Why the latest words aren't saved, for a toast. A refusal that names a
 * field gives its reason, since only fixing it helps ("Fix this first: Links
 * must start with https://"). One with nothing in the form to fix (the
 * campaign was sent meanwhile, from another tab) gives its reason and
 * "Reload the page.". Otherwise waiting helps (NOT_SAVED_YET).
 */
export function unsavedWords(state: AutosaveState): string {
  if (state.phase !== "refused" || !state.error) return NOT_SAVED_YET;
  const namesField = Object.keys(state.fieldErrors ?? {}).length > 0;
  if (namesField) return `Fix this first: ${state.error}`;
  const reason = /[.!?]$/.test(state.error.trim()) ? state.error.trim() : `${state.error.trim()}.`;
  return `${reason} Reload the page.`;
}

/**
 * The last save was refused because the campaign is no longer a draft:
 * someone sent or scheduled it meanwhile. Make a copy then copies what was
 * saved, without the changes made here since (COPY_WITHOUT_LAST_CHANGES).
 */
export function sentMeanwhile(state: AutosaveState): boolean {
  return state.phase === "refused" && state.error === NOT_A_DRAFT;
}

/** The copy's toast line when Make a copy copied what was saved, not what's on screen. */
export const COPY_WITHOUT_LAST_CHANGES =
  "It was sent or scheduled meanwhile, so the copy has what was saved, without your last changes here.";

type Timer = ReturnType<typeof setTimeout>;

export class Autosave<T> {
  private latest: T;
  /** Bumped by every change; `savedVersion` is the newest the server has. */
  private version = 0;
  private savedVersion = 0;
  private running: Promise<boolean> | null = null;
  private attempts = 0;
  private debounce: Timer | null = null;
  private retry: Timer | null = null;
  /** Closed: no more timers, and a failure isn't tried again. */
  private closed = false;
  private current: AutosaveState = SAVED;

  constructor(
    initial: T,
    private readonly save: (value: T) => Promise<SaveAnswer>,
    private readonly onState: (state: AutosaveState) => void = () => {},
    private readonly delayMs: number = SAVE_DELAY_MS
  ) {
    this.latest = initial;
  }

  get state(): AutosaveState {
    return this.current;
  }

  /** Changes the server doesn't have yet. */
  get dirty(): boolean {
    return this.savedVersion < this.version;
  }

  /** A save is on its way, or one is due. */
  get busy(): boolean {
    return this.dirty || this.running !== null;
  }

  change(value: T): void {
    this.latest = value;
    this.version += 1;
    // A failure stays on screen until a save works.
    if (this.current.phase === "saved")
      this.set({ phase: "saving", error: null, fieldErrors: null });
    this.clearDebounce();
    if (this.closed) return;
    this.debounce = setTimeout(() => {
      this.debounce = null;
      void this.saveOnce();
    }, this.delayMs);
  }

  /** Saves now, and again while changes keep coming. True once the server has everything. */
  async flush(): Promise<boolean> {
    this.clearDebounce();
    this.clearRetry();
    for (;;) {
      if (!(await this.saveOnce())) return false;
      if (!this.dirty) return true;
    }
  }

  /** The editor is closing: one last save of anything unsaved, and nothing tried after it. */
  leave(): Promise<boolean> {
    this.closed = true;
    return this.flush();
  }

  /** Open again (React mounts an editor twice in development). */
  open(): void {
    this.closed = false;
  }

  /**
   * The draft is gone (deleted, or sent meanwhile and copied): nothing more
   * to save, now or on leaving.
   */
  discard(): void {
    this.closed = true;
    this.clearDebounce();
    this.clearRetry();
    this.savedVersion = this.version;
    this.set(SAVED);
  }

  /** Waits for a save on its way, then saves the newest words if the server lacks them. */
  private async saveOnce(): Promise<boolean> {
    while (this.running) await this.running;
    if (!this.dirty) return true;
    const attempt = this.attempt();
    this.running = attempt;
    try {
      return await attempt;
    } finally {
      if (this.running === attempt) this.running = null;
    }
  }

  private async attempt(): Promise<boolean> {
    const version = this.version;
    let answer: SaveAnswer;
    try {
      answer = await this.save(this.latest);
    } catch {
      // The network, or the action itself, failed: no answer at all.
      answer = { ok: false, retry: true, error: null };
    }
    if (answer.ok) {
      this.savedVersion = Math.max(this.savedVersion, version);
      this.attempts = 0;
      this.clearRetry();
      this.set(this.dirty ? { phase: "saving", error: null, fieldErrors: null } : SAVED);
      return true;
    }
    if (!answer.retry) {
      this.attempts = 0;
      this.clearRetry();
      this.set({ phase: "refused", error: answer.error, fieldErrors: answer.fieldErrors });
      return false;
    }
    this.attempts += 1;
    this.set({ phase: "retrying", error: answer.error, fieldErrors: null });
    this.clearRetry();
    if (!this.closed) {
      this.retry = setTimeout(() => {
        this.retry = null;
        void this.saveOnce();
      }, retryDelay(this.attempts));
    }
    return false;
  }

  private set(next: AutosaveState): void {
    const now = this.current;
    if (
      now.phase === next.phase &&
      now.error === next.error &&
      now.fieldErrors === next.fieldErrors
    ) {
      return;
    }
    this.current = next;
    this.onState(next);
  }

  private clearDebounce(): void {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = null;
  }

  private clearRetry(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }
}
