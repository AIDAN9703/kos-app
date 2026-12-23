import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  SKIP_REASONS,
  type FilePeople,
  type SkipReason,
} from "@/features/marketing/lib/import-file";
import { FilePreview, FileResult, heldLine, ImportProgress, linesToCheck } from "./file-preview";

const read: FilePeople = {
  rows: 792,
  columns: { email: "Email Address", names: ["First Name", "Last Name"], birthday: "DOB" },
  people: Array.from({ length: 790 }, (_, i) => ({
    email: `guest${i}@guests.test`,
    firstName: null,
    lastName: null,
  })),
  skipped: {
    ...(Object.fromEntries(SKIP_REASONS.map((r) => [r, 0])) as Record<SkipReason, number>),
    repeat: 2,
  },
  toCheck: [],
  mistyped: [],
  unreadAnswers: [],
  readFrom: [],
  unreadColumns: [],
};
type Props = Parameters<typeof FilePreview>[0];
const html = (props: Partial<Props>) =>
  renderToStaticMarkup(
    <FilePreview
      mode="ADD"
      read={read}
      check={{ state: "ready", would: { unchanged: 0, leftOut: 0 } }}
      onRetry={() => {}}
      {...props}
    />
  );
const words = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");

describe("FilePreview", () => {
  it("says it's checking, then what the file will do", () => {
    expect(html({ check: { state: "checking" } })).toContain("Checking 790 contacts…");
    expect(
      words(html({ check: { state: "ready", would: { unchanged: 88, leftOut: 0 } } }))
    ).toContain("New contacts 702 Already in KOS Not changed 88 Skipped 2 duplicates 2");
  });

  it("names the columns it read, while it's checking and after", () => {
    const opted = { ...read, readFrom: ["Email Marketing"] };
    for (const check of [
      { state: "checking" as const },
      { state: "ready" as const, would: { unchanged: 0, leftOut: 0 } },
    ]) {
      expect(words(html({ read: opted, check }))).toContain(
        "Rows 792 Email column Email Address Name columns First Name, Last Name Opt-out column Email Marketing Birthday column DOB"
      );
    }
    expect(words(html({}))).not.toContain("Opt-out column");
  });

  it("leaves the birthday out when unsubscribing, which goes by no age", () => {
    expect(words(html({ mode: "OPT_OUT" }))).not.toContain("Birthday");
  });

  it("shows the addresses staff have to look at, only when there are some", () => {
    const odd = { ...read, toCheck: ["john smith@guests.test"] };
    expect(html({ mode: "OPT_OUT", read: odd })).toContain("john smith@guests.test");
    expect(html({ mode: "OPT_OUT" })).not.toContain("invalid");
    expect(html({})).not.toContain("Needs review");
  });

  it("warns that unsubscribing can't be undone, only when it would unsubscribe someone", () => {
    const asked = (unchanged: number, readFrom: string[] = []) =>
      words(
        html({
          mode: "OPT_OUT",
          read: { ...read, readFrom },
          check: { state: "ready", would: { unchanged, leftOut: 0 } },
        })
      );
    expect(asked(0, ["Unsubscribed"])).toContain(
      "This can't be undone Only the contact can resubscribe."
    );
    expect(asked(790)).not.toContain("can't be undone");
    expect(words(html({}))).not.toContain("undone");
    // With nothing that marks who opted out, it's everyone in the file.
    expect(asked(0)).toContain(
      "No opt-out column found: every contact in the file is unsubscribed."
    );
    expect(asked(0, ["Unsubscribed"])).not.toContain("No opt-out column");
  });

  it("names the column that holds the file, and says nothing it would do", () => {
    const held = html({ read: { ...read, people: [], unreadColumns: ["Email in/out"] } });
    expect(held).toContain('role="alert"');
    expect(words(held)).toContain("This file can't be imported yet");
    expect(words(held)).toContain('The "Email in/out" column');
    expect(words(held)).not.toMatch(/New contacts|Rows/);
  });

  it("says why the check failed, with Try again and no counts", () => {
    const failed = html({ check: { state: "failed", error: "The database is busy." } });
    expect(failed).toContain('role="alert"');
    expect(words(failed)).toContain("The database is busy. Try again");
    expect(words(failed)).not.toContain("New contacts");
  });
});

describe("a file being imported, and finished", () => {
  it("shows how far it has got, for screen readers too", () => {
    const markup = renderToStaticMarkup(<ImportProgress sent={250} total={1000} />);
    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuenow="25"');
    expect(markup).toContain('aria-valuetext="250 of 1,000 contacts"');
  });

  it("says what it did, and what's still wrong in the file", () => {
    const done = words(
      renderToStaticMarkup(
        <FileResult
          mode="ADD"
          list="Boat show"
          read={{ ...read, unreadAnswers: [{ email: "robin@guests.test", answer: "Unknown" }] }}
          progress={{ sent: 790, changed: 702, unchanged: 88, leftOut: 0 }}
        />
      )
    );
    expect(done).toContain("Import complete 702 contacts added to Boat show.");
    expect(done).toContain(
      "Contacts added 702 Already in KOS Not changed 88 Skipped 2 duplicates 2"
    );
    expect(done).toContain("Needs review 1 contact left out");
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
      '1 contact left out because the email preference isn\'t yes or no: robin@guests.test ("Unknown"). Enter yes or no in the file, then import it again.',
      "1 invalid address can't be unsubscribed: john smith@guests.test. Correct it in the file, then import it again.",
      "1 address may be misspelled and is unsubscribed as written: sam@guests.test2. If it's wrong, correct it in the file, then import it again.",
    ]);
  });

  it("writes out the first few of many", () => {
    const [line] = linesToCheck({ ...nothing, mistyped: guests(1205) });
    expect(line).toMatch(
      /^1,205 addresses may be misspelled .*: guest0@.*; guest4@guests\.test2; and 1,200 more\. Correct/
    );
    const all = linesToCheck({ ...nothing, mistyped: guests(5) })[0];
    expect(all).toContain("guest4@guests.test2. Correct");
    const unreadAnswers = guests(7).map((email) => ({ email, answer: "?" }));
    expect(linesToCheck({ ...nothing, unreadAnswers })[0]).toMatch(
      /^7 contacts left out .*: guest0@guests\.test2 \("\?"\); /
    );
  });
});

describe("heldLine", () => {
  it("says which column can't be read and what to change", () => {
    expect(heldLine(["News"])).toBe(
      'The "News" column doesn\'t clearly show who opted out. Rename it "Email marketing" with yes or no for each contact, or delete it if it\'s unrelated. Then select the file again.'
    );
    expect(heldLine(["News", "Offers"])).toBe(
      'The "News" and "Offers" columns don\'t clearly show who opted out. Rename one "Email marketing" with yes or no for each contact, and delete the rest. Then select the file again.'
    );
    expect(heldLine([])).toBeNull();
  });
});
