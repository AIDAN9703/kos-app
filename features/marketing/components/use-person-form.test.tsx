import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ addPersonToList: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => m);

const { usePersonForm } = await import("./use-person-form");

describe("the single contact form", () => {
  const Form = () => {
    const form = usePersonForm({ onAdded: () => {} });
    return (
      <div data-disabled={form.submitDisabled}>
        <p>{form.description}</p>
        {form.fields}
        <button>{form.submitLabel}</button>
      </div>
    );
  };

  it("asks for an email and a name, and waits for the email", () => {
    const html = renderToStaticMarkup(<Form />);
    expect(html).toContain("Only add contacts who agreed to receive marketing email.");
    expect(html).toMatch(/for="person-email"[^>]*>Email/);
    expect(html).toMatch(/for="person-name"[^>]*>Name/);
    expect(html).toContain("Add contact</button>");
    expect(html).toContain('data-disabled="true"');
    expect(html).not.toContain("Enter a valid email address.");
  });
});
