import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/auth/auth-client", () => ({ useSession: () => ({ refetch: vi.fn() }) }));
vi.mock("@/features/profile/account.actions", () => ({ completeAccountDetails: vi.fn() }));

const { CompleteAccountForm } = await import("./CompleteAccountForm");

/** The form asks only for what the account lacks. */
describe("CompleteAccountForm", () => {
  const draw = (account: Parameters<typeof CompleteAccountForm>[0]["account"]) =>
    renderToStaticMarkup(<CompleteAccountForm account={account} onDone={() => undefined} />);
  const asked = (html: string) =>
    [...html.matchAll(/autoComplete="([a-z-]+)"|autocomplete="([a-z-]+)"/g)].map(
      (m) => m[1] ?? m[2]
    );

  it("a new account gives its name and a phone number", () => {
    const html = draw({ firstName: null, lastName: null, phoneNumber: null });
    expect(asked(html)).toEqual(["given-name", "family-name", "tel"]);
  });

  it("a named account gives only a phone number", () => {
    const html = draw({ firstName: "Maria", lastName: "Lopez", phoneNumber: null });
    expect(asked(html)).toEqual(["tel"]);
    expect(html).toContain("So the crew can reach you about your trip.");
  });

  it("a first name alone shows both names, the first filled in", () => {
    const html = draw({ firstName: "Maria", lastName: null, phoneNumber: "+13055550100" });
    expect(asked(html)).toEqual(["given-name", "family-name"]);
    expect(html).toContain('value="Maria"');
  });

  it("is nothing for an account that has it all", () => {
    expect(draw({ firstName: "Maria", lastName: "Lopez", phoneNumber: "+13055550100" })).toBe("");
  });
});
