import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SKIP_REASONS,
  type FilePeople,
  type SkipReason,
} from "@/features/marketing/lib/import-file";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({
  importContacts: vi.fn(),
  previewImport: vi.fn(),
}));

const { FilePreview, heldLine, linesToCheck, readFromLine, useFileForm } = await import(
  "./use-file-form"
);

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
  mistyped: [] as string[],
  unreadAnswers: [] as FilePeople["unreadAnswers"],
  readFrom: [] as string[],
  unreadColumns: [] as string[],
};
const preview = (check: Parameters<typeof FilePreview>[0]["check"]) =>
  renderToStaticMarkup(<FilePreview mode="ADD" read={read} check={check} onRetry={() => {}} />);

describe("FilePreview", () => {
  it("says it's checking, then what the file will do", () => {
    expect(preview({ state: "checking" })).toContain("Checking 790 people…");
    const words = preview({ state: "ready", would: { unchanged: 88, leftOut: 0 } })
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
    expect(words).toContain("702 new people to add 88 already in KOS, not changed 2 rows skipped");
    expect(words).toContain("2 repeated in the file");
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

  it("warns that unsubscribing can't be undone, only when it would unsubscribe someone", () => {
    const asked = (unchanged: number) =>
      renderToStaticMarkup(
        <FilePreview
          mode="OPT_OUT"
          read={read}
          check={{ state: "ready", would: { unchanged, leftOut: 0 } }}
          onRetry={() => {}}
        />
      );
    expect(asked(0)).toContain("You can&#x27;t undo this");
    expect(asked(790)).not.toContain("You can&#x27;t undo this");
    expect(preview({ state: "ready", would: { unchanged: 0, leftOut: 0 } })).not.toContain("undo");
  });

  it("names the column it read, and who it couldn't, while it's checking and after", () => {
    const html = renderToStaticMarkup(
      <FilePreview
        mode="ADD"
        read={{
          ...read,
          readFrom: ["Email Marketing"],
          unreadAnswers: [{ email: "robin@guests.test", answer: "Unknown" }],
        }}
        check={{ state: "checking" }}
        onRetry={() => {}}
      />
    ).replaceAll("&quot;", '"');
    expect(html).toContain(
      '792 rows read from this file. Read who said no from "Email Marketing".'
    );
    expect(html).toContain('robin@guests.test ("Unknown")');
    expect(preview({ state: "checking" })).not.toContain("Read who said no");
  });

  it("names the column that holds the file, and says nothing it would do", () => {
    const html = renderToStaticMarkup(
      <FilePreview
        mode="ADD"
        read={{ ...read, people: [], unreadColumns: ["Email in/out"] }}
        check={{ state: "ready", would: { unchanged: 0, leftOut: 0 } }}
        onRetry={() => {}}
      />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("the column &quot;Email in/out&quot;, so nobody");
    expect(html).toContain("KOS can&#x27;t use this file yet");
    expect(html).not.toContain("to add");
    expect(html).not.toContain("rows read");
  });

  it("says why the check failed, with Try again and no counts", () => {
    const html = preview({ state: "failed", error: "The database is busy." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("The database is busy.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("Add ");
  });
});

describe("linesToCheck", () => {
  const nothing = { toCheck: [], mistyped: [], unreadAnswers: [] };
  const guests = (n: number) => Array.from({ length: n }, (_, i) => `guest${i}@guests.test2`);

  it("says nothing when there's nothing to look at", () => {
    expect(linesToCheck(nothing)).toEqual([]);
  });

  it("has a line for each kind, with what to do about it", () => {
    expect(
      linesToCheck({
        unreadAnswers: [{ email: "robin@guests.test", answer: "Unknown" }],
        toCheck: ["john smith@guests.test"],
        mistyped: ["sam@guests.test2"],
      })
    ).toEqual([
      'KOS couldn\'t read the answer of 1 person and left them out: robin@guests.test ("Unknown"). Put a yes or a no there, then add the file again.',
      "KOS couldn't read 1 address: john smith@guests.test. Fix it in the file, then add it again.",
      "1 address looks mistyped: sam@guests.test2. KOS unsubscribes it as it is. If it's wrong, fix it in the file, then add it again.",
    ]);
  });

  it("writes out the first few of many", () => {
    const [line] = linesToCheck({ ...nothing, mistyped: guests(1205) });
    expect(line).toMatch(
      /^1,205 addresses look mistyped: guest0@.*; guest4@guests\.test2; and 1,200 more\. KOS/
    );
    const all = linesToCheck({ ...nothing, mistyped: guests(5) })[0];
    expect(all).toContain("guest4@guests.test2. KOS");
    const unreadAnswers = guests(7).map((email) => ({ email, answer: "?" }));
    expect(linesToCheck({ ...nothing, unreadAnswers })[0]).toContain(
      'the answer of 7 people and left them out: guest0@guests.test2 ("?"); '
    );
  });
});

describe("readFromLine", () => {
  it("names the columns, and says nothing of a file without one", () => {
    expect(readFromLine(["Email Marketing"])).toBe('Read who said no from "Email Marketing".');
    expect(readFromLine(["DND", "Tags"])).toBe('Read who said no from "DND" and "Tags".');
    expect(readFromLine([])).toBeNull();
  });
});

describe("heldLine", () => {
  it("says which column can't be read and what to change", () => {
    expect(heldLine(["Email in/out"])).toBe(
      'KOS can\'t tell who said no in the column "Email in/out", so nobody in this file is added or unsubscribed yet. Head it "Email marketing", with a yes for people who want email and a no for those who don\'t, or delete it if it\'s about something else. Then choose the file again.'
    );
    expect(heldLine(["News in/out", "Email in/out"])).toContain(
      'in the columns "News in/out" and "Email in/out", so nobody'
    );
    expect(heldLine([])).toBeNull();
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
