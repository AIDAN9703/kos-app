import { config, type $ZodRawIssue } from "zod/v4/core";

/**
 * The message a field shows when its schema sets none of its own ("Required",
 * "String must contain at most 60 character(s)"). These are zod 3's sentences,
 * word for word: zod 4 words them differently ("Invalid input: expected
 * string, received undefined"), and this keeps what people read unchanged.
 * It is also the one place to reword them.
 *
 * A schema's own message always wins. Anything not covered here returns
 * nothing, and zod's own wording stands.
 */
export function fallbackMessage(issue: $ZodRawIssue): string | undefined {
  switch (issue.code) {
    case "invalid_type":
      return wrongTypeMessage(String(issue.expected), issue.input);
    case "invalid_value":
      return wrongValueMessage(issue);
    case "too_small":
      return tooSmallMessage(String(issue.origin), issue.minimum, issue.inclusive, issue.exact);
    case "too_big":
      return tooBigMessage(String(issue.origin), issue.maximum, issue.inclusive, issue.exact);
    case "invalid_format":
      return formatMessage(issue);
    case "not_multiple_of":
      return `Number must be a multiple of ${issue.divisor}`;
    case "unrecognized_keys":
      return `Unrecognized key(s) in object: ${listed(issue.keys, ", ")}`;
    case "invalid_union":
      return unionMessage(issue);
    case "custom":
      return "Invalid input";
    default:
      return undefined;
  }
}

/**
 * Makes fallbackMessage the wording for every schema, on this side of the
 * wire: the server (instrumentation.ts), the browser (instrumentation-client.ts)
 * and the tests (test/setup.ts) each call it once, before anything is checked.
 */
export function registerFallbackMessages(): void {
  config({ customError: fallbackMessage });
}

/** The codes of a broken rule (too long, not a URL), as against a value of the wrong type. */
const RULE_CODES = new Set([
  "too_small",
  "too_big",
  "invalid_format",
  "not_multiple_of",
  "unrecognized_keys",
  "custom",
]);

/** None of a union's members took the value ("a URL, or nothing"). */
function unionMessage(issue: Extract<$ZodRawIssue, { code: "invalid_union" }>): string {
  // A union keyed on one field (kind: "INCOME" | "EXPENSE") names the values that field takes.
  if (issue.discriminator && Array.isArray(issue.options)) {
    return `Invalid discriminator value. Expected ${listed(issue.options)}`;
  }
  // zod 3 answered with the first member that was the right type but broke a
  // rule, so `z.string().url("Invalid URL format")` kept its own words.
  const nearMiss = issue.errors.find(
    (issues) => issues.length > 0 && issues.every((each) => RULE_CODES.has(each.code))
  );
  return nearMiss?.[0].message ?? "Invalid input";
}

/** 'a' | 'b': how zod 3 listed the values a field takes. */
function listed(values: readonly unknown[], separator = " | "): string {
  return values
    .map((value) => (typeof value === "string" ? `'${value}'` : String(value)))
    .join(separator);
}

/** What zod 3 called a value's type ("nan", "null", "array", "date"). */
function typeName(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") return Number.isNaN(value) ? "nan" : "number";
  if (Array.isArray(value)) return "array";
  if (value instanceof Date) return "date";
  if (value instanceof Map) return "map";
  if (value instanceof Set) return "set";
  return typeof value;
}

/** zod 4's names for what a field takes, in zod 3's words. */
const EXPECTED: Record<string, string> = { int: "integer", tuple: "array", record: "object" };

function wrongTypeMessage(expected: string, input: unknown): string {
  if (input === undefined) return "Required";
  // A whole number was wanted and a number arrived, so it had a fraction.
  if (expected === "int" && typeof input === "number") return "Expected integer, received float";
  // A date that couldn't be read ("junk", or one left blank).
  if (expected === "date" && input instanceof Date) return "Invalid date";
  // zod 3 let Infinity through unless the schema said .finite(); zod 4 always refuses it.
  if (expected === "number" && typeof input === "number" && !Number.isNaN(input)) {
    return "Number must be finite";
  }
  return `Expected ${EXPECTED[expected] ?? expected}, received ${typeName(input)}`;
}

/** A value outside an enum's list, or not the one literal allowed. */
function wrongValueMessage(issue: Extract<$ZodRawIssue, { code: "invalid_value" }>): string {
  const { input, values } = issue;
  const def = issue.inst?._zod.def;
  const isEnum = def !== undefined && "type" in def && def.type === "enum";
  if (!isEnum) {
    return `Invalid literal value, expected ${values.length === 1 ? JSON.stringify(values[0]) : listed(values)}`;
  }
  if (input === undefined) return "Required";
  if (typeof input !== "string") return `Expected ${listed(values)}, received ${typeName(input)}`;
  return `Invalid enum value. Expected ${listed(values)}, received '${input}'`;
}

function tooSmallMessage(
  origin: string,
  minimum: number | bigint,
  inclusive: boolean | undefined,
  exact: boolean | undefined
): string {
  if (origin === "string") {
    return `String must contain ${exact ? "exactly" : inclusive ? "at least" : "over"} ${minimum} character(s)`;
  }
  if (origin === "array") {
    return `Array must contain ${exact ? "exactly" : inclusive ? "at least" : "more than"} ${minimum} element(s)`;
  }
  const bound = exact
    ? "exactly equal to "
    : inclusive
      ? "greater than or equal to "
      : "greater than ";
  if (origin === "number" || origin === "int" || origin === "bigint")
    return `Number must be ${bound}${minimum}`;
  if (origin === "date") return `Date must be ${bound}${new Date(Number(minimum))}`;
  return "Invalid input";
}

function tooBigMessage(
  origin: string,
  maximum: number | bigint,
  inclusive: boolean | undefined,
  exact: boolean | undefined
): string {
  if (origin === "string") {
    return `String must contain ${exact ? "exactly" : inclusive ? "at most" : "under"} ${maximum} character(s)`;
  }
  if (origin === "array") {
    return `Array must contain ${exact ? "exactly" : inclusive ? "at most" : "less than"} ${maximum} element(s)`;
  }
  const bound = exact ? "exactly" : inclusive ? "less than or equal to" : "less than";
  if (origin === "number" || origin === "int") return `Number must be ${bound} ${maximum}`;
  if (origin === "bigint") return `BigInt must be ${bound} ${maximum}`;
  if (origin === "date") {
    return `Date must be ${exact ? "exactly" : inclusive ? "smaller than or equal to" : "smaller than"} ${new Date(Number(maximum))}`;
  }
  return "Invalid input";
}

/** zod 4's names for a text format, where zod 3 used another. */
const FORMAT: Record<string, string> = {
  guid: "uuid",
  ipv4: "ip",
  ipv6: "ip",
  cidrv4: "cidr",
  cidrv6: "cidr",
};

function formatMessage(issue: Extract<$ZodRawIssue, { code: "invalid_format" }>): string {
  switch (issue.format) {
    case "regex":
      return "Invalid";
    case "starts_with":
      return `Invalid input: must start with "${issue.prefix}"`;
    case "ends_with":
      return `Invalid input: must end with "${issue.suffix}"`;
    case "includes":
      return `Invalid input: must include "${issue.includes}"`;
    default:
      return `Invalid ${FORMAT[issue.format] ?? issue.format}`;
  }
}
