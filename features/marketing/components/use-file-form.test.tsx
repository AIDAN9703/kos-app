import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({
  importContacts: vi.fn(),
  previewImport: vi.fn(),
}));

const { useFileForm } = await import("./use-file-form");

describe("the file form", () => {
  const Form = () => {
    const form = useFileForm();
    return (
      <div data-disabled={form.submitDisabled}>
        <p>{form.description}</p>
        {form.fields}
        <button>{form.submitLabel}</button>
      </div>
    );
  };

  it("starts with one line and a file to choose, asks nothing about how they agreed", () => {
    const html = renderToStaticMarkup(<Form />);
    expect(html).toContain("Only add contacts who agreed to receive marketing email.");
    expect(html).toContain("Select CSV file");
    expect(html).toContain("CSV with an email column, up to 20,000 rows.");
    expect(html).toMatch(/Import as.*Subscribed.*Unsubscribed/);
    expect(html).toContain("Add contacts</button>");
    expect(html).toContain('data-disabled="true"');
    expect(html).not.toMatch(/how did they|when did they/i);
  });
});
