import { createEmailVerificationToken } from "better-auth/api";
import { describe, expect, it } from "vitest";

import { isEmailChangeToken, readEmailLinkToken } from "./verification-token";

const SECRET = "verification-token-test-secret-0123456789";

/** A token in the JWT shape, with any payload (the signature isn't read). */
function tokenWith(payload: object): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part(payload)}.signature`;
}

describe("readEmailLinkToken", () => {
  it("reads a plain confirm token as Better Auth makes it", async () => {
    const token = await createEmailVerificationToken(SECRET, "Maria@Example.com");
    expect(readEmailLinkToken(token)).toEqual({
      email: "maria@example.com",
      updateTo: null,
      requestType: null,
    });
  });

  it("reads an email-change token's new address and step", async () => {
    const token = await createEmailVerificationToken(
      SECRET,
      "pat@example.com",
      "Pat.New@Example.com",
      3600,
      { requestType: "change-email-verification" }
    );
    expect(readEmailLinkToken(token)).toEqual({
      email: "pat@example.com",
      updateTo: "pat.new@example.com",
      requestType: "change-email-verification",
    });
  });

  it("is null for anything that isn't a readable token", () => {
    expect(readEmailLinkToken(undefined)).toBeNull();
    expect(readEmailLinkToken(42)).toBeNull();
    expect(readEmailLinkToken("")).toBeNull();
    expect(readEmailLinkToken("not-a-token")).toBeNull();
    expect(readEmailLinkToken("a.%%%.c")).toBeNull();
    expect(readEmailLinkToken(`a.${Buffer.from("[1]").toString("base64url")}.c`)).toEqual({
      email: null,
      updateTo: null,
      requestType: null,
    });
    expect(readEmailLinkToken(`a.${Buffer.from("null").toString("base64url")}.c`)).toBeNull();
  });

  it("ignores fields that aren't text", () => {
    expect(readEmailLinkToken(tokenWith({ email: 7, updateTo: "", requestType: {} }))).toEqual({
      email: null,
      updateTo: null,
      requestType: null,
    });
  });
});

describe("isEmailChangeToken", () => {
  it("is true only when the token names a new address", async () => {
    expect(
      isEmailChangeToken(
        await createEmailVerificationToken(SECRET, "pat@example.com", "new@example.com", 3600, {
          requestType: "change-email-confirmation",
        })
      )
    ).toBe(true);
    expect(isEmailChangeToken(await createEmailVerificationToken(SECRET, "pat@example.com"))).toBe(
      false
    );
    expect(isEmailChangeToken(tokenWith({ email: "pat@example.com", updateTo: "" }))).toBe(false);
    expect(isEmailChangeToken("not-a-token")).toBe(false);
    expect(isEmailChangeToken(null)).toBe(false);
  });
});
