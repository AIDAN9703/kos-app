import { beforeEach, describe, expect, it, vi } from "vitest";
import { SamePersonQuestion } from "./domain/same-person";

const door = vi.hoisted(() => ({ updateCustomer: vi.fn(async (_raw: unknown) => {}) }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("./customers.data", () => door);

const { updateCustomerAction } = await import("./customers.actions");

/** What the person page's Email row is told, so it knows to ask. */
describe("updateCustomerAction", () => {
  const sam = { id: "c-sam", name: "Sam", email: "sam@example.com", unsubscribed: true };

  beforeEach(() => door.updateCustomer.mockReset());

  it("hands back who has the address, unsaved, and sends staff's yes along", async () => {
    door.updateCustomer.mockRejectedValueOnce(new SamePersonQuestion(sam));
    expect(await updateCustomerAction("c-1", { email: sam.email })).toEqual({
      success: false,
      error: "Not saved. Sam is on the mailing list with that email.",
      samePerson: sam,
    });

    expect(await updateCustomerAction("c-1", { email: sam.email }, sam.id)).toMatchObject({
      success: true,
    });
    expect(door.updateCustomer).toHaveBeenLastCalledWith({
      customerId: "c-1",
      patch: { email: sam.email },
      samePersonAs: sam.id,
    });
  });
});
