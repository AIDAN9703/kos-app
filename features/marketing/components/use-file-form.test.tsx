import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SKIP_REASONS, type SkipReason } from "@/features/marketing/lib/import-file";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({
  importContacts: vi.fn(),
  previewImport: vi.fn(),
}));

const { FilePreview, useFileForm } = await import("./use-file-form");

const read = {
  rows: 792,
  people: Array.from({ length: 790 }, (_, i) => ({
    email: `guest${i}@guests.test`,
    firstName: null,
    lastName: null,
  })),
  skipped: {
    ...(Object.fromEntries(SKIP_REASONS.map((r) => [r, 0])) as Record<SkipReason, number>),
    repeat: 2,
  },
  toCheck: [] as string[],
};
const preview = (check: Parameters<typeof FilePreview>[0]["check"]) =>
  renderToStaticMarkup(<FilePreview mode="ADD" read={read} check={check} onRetry={() => {}} />);

describe("FilePreview", () => {
  it("says it's checking, then what the file will do", () => {
    expect(preview({ state: "checking" })).toContain("Checking 790 people…");
    expect(preview({ state: "ready", would: { unchanged: 88, leftOut: 0 } })).toContain(
      "Add 702 new people. 88 are already in KOS and stay as they were. 2 rows skipped (2 repeated in the file)."
    );
    expect(preview({ state: "checking" })).toContain("792 rows read from this file.");
  });

  it("shows the addresses staff have to look at, only when there are some", () => {
    const unsubscribing = (toCheck: string[]) =>
      renderToStaticMarkup(
        <FilePreview
          mode="OPT_OUT"
          read={{ ...read, toCheck }}
          check={{ state: "ready", would: { unchanged: 0, leftOut: 0 } }}
          onRetry={() => {}}
        />
      );
    expect(unsubscribing(["john smith@guests.test"])).toContain("john smith@guests.test");
    expect(unsubscribing([])).not.toContain("couldn&#x27;t read");
  });

  it("says why the check failed, with Try again and no counts", () => {
    const html = preview({ state: "failed", error: "The database is busy." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("The database is busy.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("Add ");
  });
});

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
    expect(html).toContain("Only add people who said yes to hearing from KOS.");
    expect(html).toContain("Choose a file");
    expect(html).toContain("These people asked not to be emailed");
    expect(html).toContain('data-disabled="true"');
    expect(html).not.toMatch(/how did they|when did they/i);
  });
});
