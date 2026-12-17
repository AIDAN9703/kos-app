import { describe, expect, it } from "vitest";
import { z } from "zod";

/** The messages for a value a schema refuses. test/setup.ts has registered the fallback wording. */
function messages(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe("the fallback messages", () => {
  it("say Required for a value left out", () => {
    expect(messages(z.string(), undefined)).toEqual(["Required"]);
    expect(messages(z.number(), undefined)).toEqual(["Required"]);
    expect(messages(z.enum(["a", "b"]), undefined)).toEqual(["Required"]);
    expect(z.object({ name: z.string() }).safeParse({}).error?.flatten().fieldErrors).toEqual({
      name: ["Required"],
    });
  });

  it("name the type that arrived in place of the one wanted", () => {
    expect(messages(z.string(), 5)).toEqual(["Expected string, received number"]);
    expect(messages(z.string(), null)).toEqual(["Expected string, received null"]);
    expect(messages(z.number(), Number.NaN)).toEqual(["Expected number, received nan"]);
    expect(messages(z.boolean(), "yes")).toEqual(["Expected boolean, received string"]);
    expect(messages(z.array(z.string()), {})).toEqual(["Expected array, received object"]);
    expect(messages(z.object({}), [])).toEqual(["Expected object, received array"]);
    expect(messages(z.number().int(), 1.5)).toEqual(["Expected integer, received float"]);
    expect(messages(z.coerce.number(), "abc")).toEqual(["Expected number, received nan"]);
  });

  it("say a date couldn't be read", () => {
    expect(messages(z.coerce.date(), "junk")).toEqual(["Invalid date"]);
    expect(messages(z.date(), "2027-01-15")).toEqual(["Expected date, received string"]);
  });

  it("give the bounds of text, numbers and lists", () => {
    expect(messages(z.string().min(2), "x")).toEqual([
      "String must contain at least 2 character(s)",
    ]);
    expect(messages(z.string().max(2), "xxx")).toEqual([
      "String must contain at most 2 character(s)",
    ]);
    expect(messages(z.string().length(2), "x")).toEqual([
      "String must contain exactly 2 character(s)",
    ]);
    expect(messages(z.number().min(1), 0)).toEqual(["Number must be greater than or equal to 1"]);
    expect(messages(z.number().positive(), 0)).toEqual(["Number must be greater than 0"]);
    expect(messages(z.number().max(10), 11)).toEqual(["Number must be less than or equal to 10"]);
    expect(messages(z.number().multipleOf(5), 7)).toEqual(["Number must be a multiple of 5"]);
    expect(messages(z.array(z.string()).min(1), [])).toEqual([
      "Array must contain at least 1 element(s)",
    ]);
    expect(messages(z.array(z.string()).max(1), ["a", "b"])).toEqual([
      "Array must contain at most 1 element(s)",
    ]);
  });

  it("name the format text has to follow", () => {
    expect(messages(z.string().email(), "x")).toEqual(["Invalid email"]);
    expect(messages(z.string().url(), "x")).toEqual(["Invalid url"]);
    expect(messages(z.string().guid(), "x")).toEqual(["Invalid uuid"]);
    expect(messages(z.string().datetime(), "x")).toEqual(["Invalid datetime"]);
    expect(messages(z.string().regex(/^\d+$/), "x")).toEqual(["Invalid"]);
    expect(messages(z.string().startsWith("https://"), "x")).toEqual([
      'Invalid input: must start with "https://"',
    ]);
  });

  it("list the values a choice takes", () => {
    expect(messages(z.enum(["a", "b"]), "c")).toEqual([
      "Invalid enum value. Expected 'a' | 'b', received 'c'",
    ]);
    expect(messages(z.enum(["a", "b"]), 5)).toEqual(["Expected 'a' | 'b', received number"]);
    expect(messages(z.literal(true), false)).toEqual(["Invalid literal value, expected true"]);
    expect(
      messages(
        z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("INCOME") }),
          z.object({ kind: z.literal("EXPENSE") }),
        ]),
        { kind: "OTHER" }
      )
    ).toEqual(["Invalid discriminator value. Expected 'INCOME' | 'EXPENSE'"]);
  });

  it("name a key an object doesn't take", () => {
    expect(messages(z.object({ a: z.string() }).strict(), { a: "x", b: 1 })).toEqual([
      "Unrecognized key(s) in object: 'b'",
    ]);
  });

  it("answer for a union with the member that came closest", () => {
    const urlOrEmpty = z.union([z.string().url("Invalid URL format"), z.string().length(0)]);
    expect(messages(urlOrEmpty, "not a url")).toEqual(["Invalid URL format"]);
    expect(messages(z.union([z.string(), z.number()]), true)).toEqual(["Invalid input"]);
  });

  it("leave a schema's own message alone", () => {
    expect(messages(z.string().min(2, "Give the boat a name"), "x")).toEqual([
      "Give the boat a name",
    ]);
    expect(messages(z.enum(["a", "b"], { error: "Pick the type" }), "c")).toEqual([
      "Pick the type",
    ]);
    expect(
      messages(
        z.string().refine(() => false, "Pick a month"),
        "x"
      )
    ).toEqual(["Pick a month"]);
  });
});
