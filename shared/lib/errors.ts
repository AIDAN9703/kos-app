import type { ZodError, ZodType, ZodTypeDef } from "zod";

/**
 * Failures whose message is safe to show the person. The data layer throws
 * them; server actions turn them into { success: false, error } (actionError)
 * and API routes into a status code (apiErrorFrom). Anything else thrown is a
 * bug: it stays in the server log and the person sees a generic message.
 */
export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 = 400
  ) {
    super(message);
    this.name = "UserFacingError";
  }
}

/** Not signed in (401), not allowed (403), or not theirs or not there (404). */
export class AccessDenied extends UserFacingError {
  constructor(message = "You don't have access to that.", status: 401 | 403 | 404 = 403) {
    super(message, status);
    this.name = "AccessDenied";
  }
}

/** Input that failed validation, with messages per field for inline forms. */
export class InvalidFields extends UserFacingError {
  constructor(
    readonly fieldErrors: Record<string, string[]>,
    message = "Please check the highlighted fields."
  ) {
    super(message, 400);
    this.name = "InvalidFields";
  }
}

/** Zod's failures as InvalidFields, one message list per field. */
export function invalidFieldsFrom(error: ZodError): InvalidFields {
  return new InvalidFields(
    Object.fromEntries(
      Object.entries(error.flatten().fieldErrors).filter(
        (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0
      )
    )
  );
}

/**
 * The Postgres error code behind a failed query ("23503" = a row still
 * referenced elsewhere). Drizzle wraps the driver's error in `cause`.
 */
export function pgErrorCode(error: unknown): string | undefined {
  for (let e = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

/** A row that holds a boat's time: what a taken slot clashed with. */
export interface SlotConflict {
  boatId: string;
  startsAt: Date;
  busyUntil: Date;
  kind: string;
  tripRef: string | null;
}

/** The boat's time was taken first (the busy_time exclusion constraint). */
export class SlotTakenError extends UserFacingError {
  constructor(
    readonly conflicts: SlotConflict[],
    message = "These dates were just taken."
  ) {
    super(message, 409);
    this.name = "SlotTakenError";
  }
}

/** A trip can't make this stage move, e.g. "KOS-1042 is Lost: reopen it first". */
export class StageError extends UserFacingError {
  constructor(from: string, to: string, message?: string) {
    super(message ?? `A ${stageLabel(from)} trip can't move to ${stageLabel(to)}.`, 409);
    this.name = "StageError";
  }
}

/** "PAY_LATER" → "Pay later". */
function stageLabel(stage: string): string {
  const words = stage.toLowerCase().replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * One broken rule. A hard one refuses the change. A warning refuses it only
 * until the person resubmits with `acknowledgeWarnings`.
 */
export interface RuleViolation {
  code: string;
  message: string;
  hard: boolean;
}

/** The change breaks rules (hard ones first in the message). */
export class RuleError extends UserFacingError {
  constructor(readonly violations: RuleViolation[]) {
    const hard = violations.filter((v) => v.hard);
    const shown = hard.length > 0 ? hard : violations;
    super(shown.map((v) => v.message).join(" ") || "That breaks a booking rule.", 400);
    this.name = "RuleError";
  }
}

/** It clashes with a row that's already there (a known unique constraint). */
export class ConflictError extends UserFacingError {
  constructor(message: string) {
    super(message, 409);
    this.name = "ConflictError";
  }
}

/** The Postgres constraint behind a failed query, like pgErrorCode. */
export function pgConstraintName(error: unknown): string | undefined {
  for (let e = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const constraint = (e as { constraint?: unknown }).constraint;
    if (typeof constraint === "string") return constraint;
  }
  return undefined;
}

/** 23P01: an exclusion constraint (this one, when named) refused the row. */
export function isExclusionViolation(error: unknown, constraint?: string): boolean {
  return (
    pgErrorCode(error) === "23P01" &&
    (constraint === undefined || pgConstraintName(error) === constraint)
  );
}

/** 23505: a unique constraint (this one, when named) refused the row. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  return (
    pgErrorCode(error) === "23505" &&
    (constraint === undefined || pgConstraintName(error) === constraint)
  );
}

/**
 * Throws RuleError when a rule is broken: always for a hard one, and for
 * warnings until the person has acknowledged them.
 */
export function assertNoHardViolations(
  v: readonly RuleViolation[],
  acknowledgeWarnings: boolean
): void {
  if (v.some((violation) => violation.hard) || (v.length > 0 && !acknowledgeWarnings)) {
    throw new RuleError([...v]);
  }
}

/** The body of a contract stub that isn't built yet. It's a bug if it runs. */
export function notImplemented(name: string): never {
  throw new Error(`Not implemented: ${name}`);
}

/**
 * The parsed input, or InvalidFields with a message per field. The schema's
 * input type is left open (`unknown`), so schemas with defaults and
 * transforms fit: zod 3's `ZodType<T>` would demand input = output.
 */
export function parseOrThrow<T>(schema: ZodType<T, ZodTypeDef, unknown>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw invalidFieldsFrom(result.error);
  return result.data;
}
