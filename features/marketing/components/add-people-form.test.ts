import { describe, expect, it } from "vitest";
import { emailProblem } from "./add-people-form";

describe("emailProblem", () => {
  it("stops an address that isn't one before the server is asked", () => {
    for (const typed of ["robin@", "robin", "robin at example.com", "@example.com"]) {
      expect(emailProblem(typed)).toBe("Enter a valid email address.");
    }
  });

  it("lets a good one through, however it was typed", () => {
    expect(emailProblem("robin@example.com")).toBeNull();
    expect(emailProblem("  Robin@Example.com ")).toBeNull();
  });

  it("leaves a real address that can't be used to the server, which says why", () => {
    expect(emailProblem("abc@reply.boatsetter.com")).toBeNull();
    expect(emailProblem("robin@mailinator.com")).toBeNull();
  });
});
