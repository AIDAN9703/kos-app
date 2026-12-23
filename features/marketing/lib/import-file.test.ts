import { describe, expect, it } from "vitest";
import { parseCsv } from "./contact-import";
import {
  checkImportAddress,
  peopleIn,
  readRows,
  SKIP_REASONS,
  type ImportMode,
} from "./import-file";

const TODAY = new Date(2026, 11, 23);
const bytes = (text: string) => new TextEncoder().encode(text);
const read = (csv: string, mode: ImportMode = "ADD") => peopleIn(parseCsv(csv), mode, TODAY);
const emails = (csv: string, mode?: ImportMode) => read(csv, mode).people.map((p) => p.email);

describe("peopleIn", () => {
  it("reads names and addresses by their headings, each address once", () => {
    const out = read(
      "First Name,Last Name,Email Address\nRobin,Shore,Robin@Guests.test\n Dana ,,dana@guests.test\nRob,S,robin@guests.test\n"
    );
    expect(out.people).toEqual([
      { email: "robin@guests.test", firstName: "Robin", lastName: "Shore" },
      { email: "dana@guests.test", firstName: "Dana", lastName: null },
    ]);
    expect(out.skipped).toMatchObject({ repeat: 1, broken: 0 });
  });

  it("splits a full name, and never takes an address for a name", () => {
    expect(
      read("Customer,Email\nSam Van Dyke,sam@guests.test\ndana@guests.test,dana@guests.test").people
    ).toEqual([
      { email: "sam@guests.test", firstName: "Sam", lastName: "Van Dyke" },
      { email: "dana@guests.test", firstName: null, lastName: null },
    ]);
  });

  it("keeps the first person of a file with no headings", () => {
    expect(emails("robin@guests.test\ndana@guests.test")).toEqual([
      "robin@guests.test",
      "dana@guests.test",
    ]);
    expect(emails("Robin,robin@guests.test\nDana,dana@guests.test")).toHaveLength(2);
  });

  it("finds the address column, not another whose heading says email", () => {
    expect(
      emails(
        "Accepts Email Marketing,Email,Notes\nyes,robin@guests.test,friend of dana@guests.test"
      )
    ).toEqual(["robin@guests.test"]);
    expect(emails("Name,Contact\nRobin,robin@guests.test")).toEqual(["robin@guests.test"]);
  });

  it("counts every row it skips, with why", () => {
    const csv = [
      "Name,Email,Birthday",
      "Robin,robin@guests.test,1980-01-02",
      "No Address,,",
      "Broken,robin at guests,",
      "Throwaway,x@mailinator.com,",
      "Boatsetter,abc@reply.boatsetter.com,",
      "Kid,kid@guests.test,4/30/2012",
      "Eighteen,eighteen@guests.test,12/23/2008",
      "Grown,grown@guests.test,4/30/85",
      "Again,ROBIN@guests.test,",
    ].join("\n");
    const out = read(csv);
    expect(out.people.map((p) => p.email)).toEqual([
      "robin@guests.test",
      "eighteen@guests.test",
      "grown@guests.test",
    ]);
    expect(out.skipped).toEqual({
      noEmail: 1,
      broken: 1,
      throwaway: 1,
      bookingSite: 1,
      minor: 1,
      askedOut: 0,
      notMarkedOut: 0,
      repeat: 1,
    });
    expect(out.rows).toBe(9);
    expect(out.people.length + SKIP_REASONS.reduce((n, r) => n + out.skipped[r], 0)).toBe(9);
  });

  it("never drops an address that asked not to be emailed for looking like spam or for its age", () => {
    const csv =
      "Email,Birthday\nx@mailinator.com,\nivan@mail.ru,\njosé@guests.test,\nkid@guests.test,4/30/2012\nrobin at guests,";
    expect(emails(csv, "OPT_OUT")).toEqual([
      "x@mailinator.com",
      "ivan@mail.ru",
      "josé@guests.test",
      "kid@guests.test",
    ]);
    expect(read(csv, "OPT_OUT").skipped).toMatchObject({ broken: 1, minor: 0, throwaway: 0 });
    expect(emails(csv, "ADD")).toEqual([]);
  });

  it("reads 5,000 rows, and reads them the same twice", () => {
    const csv = ["Email", ...Array.from({ length: 5000 }, (_, i) => `guest${i}@guests.test`)].join(
      "\r\n"
    );
    expect(read(csv).people).toHaveLength(5000);
    expect(read(csv)).toEqual(read(csv));
  });
});

describe("a file that says who unsubscribed", () => {
  const files: Record<string, string> = {
    "Resend's contacts":
      "id,created_at,first_name,last_name,email,unsubscribed\n1,2026-01-01,Robin,Shore,robin@guests.test,true\n2,2026-01-01,Dana,Lee,dana@guests.test,false",
    "Mailchimp's unsubscribed export":
      "Email Address,First Name,Last Name,MEMBER_RATING,UNSUB_TIME,UNSUB_REASON\nrobin@guests.test,Robin,Shore,2,2026-02-03 10:00:00,N/A\ndana@guests.test,Dana,Lee,3,,",
    "Mailchimp's statuses":
      "Email,Status\nrobin@guests.test,Unsubscribed\ndana@guests.test,Subscribed",
    "Mailchimp's cleaned addresses":
      "Email Address,CLEAN_TIME\nrobin@guests.test,2026-02-03 10:00:00\ndana@guests.test,",
    "GoHighLevel's DND":
      "Contact Id,First Name,Email,DND,DND SMS\na,Robin,robin@guests.test,TRUE,false\nb,Dana,dana@guests.test,false,true",
    "a shop's yes and no":
      "First Name,Email,Accepts Email Marketing,Accepts SMS Marketing\nRobin,robin@guests.test,no,yes\nDana,dana@guests.test,yes,no",
    "a subscribed column": "email,Subscribed\nrobin@guests.test,FALSE\ndana@guests.test,TRUE",
    "an opt-out column": "Email,emailOptOut\nrobin@guests.test,1\ndana@guests.test,0",
    "a do-not-contact column":
      "Email,Do not contact\nrobin@guests.test,asked in March\ndana@guests.test,",
  };

  it("never signs those people up, and counts them apart", () => {
    for (const [name, csv] of Object.entries(files)) {
      const out = read(csv);
      expect(
        out.people.map((p) => p.email),
        name
      ).toEqual(["dana@guests.test"]);
      expect(out.skipped, name).toMatchObject({ askedOut: 1, notMarkedOut: 0 });
    }
  });

  it("unsubscribes only the ones it marks, when it's added as people who asked", () => {
    for (const [name, csv] of Object.entries(files)) {
      const out = read(csv, "OPT_OUT");
      expect(
        out.people.map((p) => p.email),
        name
      ).toEqual(["robin@guests.test"]);
      expect(out.skipped, name).toMatchObject({ askedOut: 0, notMarkedOut: 1 });
    }
  });

  it("reads a tag among others, and takes any row of theirs for the person", () => {
    const csv =
      'Email,Tags\nrobin@guests.test,"boat show, Unsubscribed"\ndana@guests.test,boat show\nrobin@guests.test,vip';
    expect(read(csv)).toMatchObject({
      people: [{ email: "dana@guests.test" }],
      skipped: { askedOut: 2, repeat: 0 },
    });
    // A tag alone doesn't make it a list of who asked and who didn't: everyone in it goes.
    expect(emails(csv, "OPT_OUT")).toEqual(["robin@guests.test", "dana@guests.test"]);
  });

  it("takes everyone in a plain list of people who asked, whatever else it says", () => {
    const csv = "Email,Unsubscribed\nrobin@guests.test,\ndana@guests.test,no";
    expect(emails(csv, "OPT_OUT")).toEqual(["robin@guests.test", "dana@guests.test"]);
  });

  /** Two people, Robin's cell under `heading` a No and Dana's a Yes, and what each kind of file does. */
  const yesNo = (heading: string, robin = "No", dana = "Yes") => {
    const csv = `Email,"${heading}"\nrobin@guests.test,${robin}\ndana@guests.test,${dana}`;
    return { added: emails(csv), unsubscribed: emails(csv, "OPT_OUT"), skipped: read(csv).skipped };
  };

  it("reads a plain yes or no under any heading about email", () => {
    for (const heading of [
      "Email Marketing",
      "Marketing emails",
      "Promotional emails",
      "Receive emails?",
      "OK to email",
      "OK to e-mails?",
      "Marketing Allowed",
      "Marketing Preference",
      "Marketing status",
      "Mailing list",
      "Subscribe",
      "Send me offers (Yes/No)",
      "Subscribed Y/N",
      "Email Opt-In",
      "Email consent",
      "Receive emails and texts",
    ]) {
      const out = yesNo(heading);
      expect(out.added, heading).toEqual(["dana@guests.test"]);
      expect(out.unsubscribed, heading).toEqual(["robin@guests.test"]);
      expect(out.skipped, heading).toMatchObject({ askedOut: 1 });
      expect(yesNo(heading, "0", "1").added, heading).toEqual(["dana@guests.test"]);
    }
  });

  it("reads one that asks the other way round", () => {
    for (const heading of [
      "No marketing emails",
      "Don't email",
      "Do Not Email",
      "Exclude from mailing list",
      "Not subscribed",
    ]) {
      const out = yesNo(heading, "Yes", "No");
      expect(out.added, heading).toEqual(["dana@guests.test"]);
      expect(out.unsubscribed, heading).toEqual(["robin@guests.test"]);
    }
  });

  it("takes a column for one only when every filled cell is a yes or a no, and it's about what they want", () => {
    const both = ["robin@guests.test", "dana@guests.test"];
    expect(yesNo("Marketing source", "no", "Boat show").added).toEqual(both);
    expect(yesNo("Emails", "0", "12").added).toEqual(both);
    expect(yesNo("Email verified").added).toEqual(both);
    expect(yesNo("Promo code used").added).toEqual(both);
    expect(yesNo("Receive texts?").added).toEqual(both);
    expect(yesNo("Been on a boat before").added).toEqual(both);
    // A blank is no answer.
    expect(yesNo("Email Marketing", "", "Yes").added).toEqual(both);
  });

  it("leaves texts, links and other statuses out of it", () => {
    const csv = [
      "Name,Email,Trip status,SMS status,Unsubscribe link,Photo release opt out",
      "Robin,robin@guests.test,Completed,Unsubscribed,https://example.com/u/1,yes",
      "Dana,dana@guests.test,Cancelled,Active,https://example.com/u/2,no",
    ].join("\n");
    expect(emails(csv)).toEqual(["robin@guests.test", "dana@guests.test"]);
    expect(emails(csv, "OPT_OUT")).toHaveLength(2);
  });
});

describe("a file of people who asked not to be emailed", () => {
  const optOut = (csv: string) => emails(csv, "OPT_OUT").sort();

  it("takes every address in the row, whichever column it's in", () => {
    const csv =
      "Email,Secondary email,Notes\nrobin@guests.test,robin.home@guests.test,see https://example.com/u?e=x@guests.test\n,dana@guests.test,wrote from sam@guests.test too";
    expect(optOut(csv)).toEqual([
      "dana@guests.test",
      "robin.home@guests.test",
      "robin@guests.test",
    ]);
    // One in the middle of a note may be anyone's: staff look at it.
    expect(read(csv, "OPT_OUT").toCheck).toEqual(["wrote from sam@guests.test too"]);
    // Adding takes the email column only.
    expect(emails(csv)).toEqual(["robin@guests.test"]);
  });

  it("reads a name with its address, and two addresses in one cell, both ways", () => {
    const csv = 'Email\nRobin Shore <robin@guests.test>\n"dana@guests.test; sam@guests.test"';
    for (const mode of ["ADD", "OPT_OUT"] as const) {
      expect(emails(csv, mode)).toEqual([
        "robin@guests.test",
        "dana@guests.test",
        "sam@guests.test",
      ]);
      expect(read(csv, mode)).toMatchObject({ rows: 2, skipped: { broken: 0 } });
    }
  });

  it("never takes the end of a mistyped address for somebody else's", () => {
    for (const typed of [
      "john smith@guests.test",
      '"john,smith@guests.test"',
      "jane. doe@guests.test",
      "mary - jones@guests.test",
      "john;smith@guests.test",
      "john: smith@guests.test",
      "john smith@guests.test <john.smith@guests.test>",
    ]) {
      const csv = `Name,Email\nJohn Smith,${typed}\nDana,dana@guests.test`;
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        const out = read(csv, mode);
        expect(
          out.people.map((p) => p.email),
          typed
        ).toEqual(["dana@guests.test"]);
        expect(out.skipped, typed).toMatchObject({ broken: 1 });
        expect(out.toCheck, typed).toEqual(mode === "ADD" ? [] : [typed.replace(/"/g, "")]);
      }
    }
  });

  it("hands staff what it can't read, and only from the rows that asked", () => {
    const csv = [
      "Email,Notes,Unsubscribed",
      "robin@guests.test,also robin@guests.test,yes",
      ",wrote from sam@guests.test,yes",
      "robin at guests,,yes",
      "dana smith@guests.test,,no",
      "abc@reply.boatsetter.com,,yes",
      ",,yes",
    ].join("\n");
    expect(read(csv, "OPT_OUT")).toMatchObject({
      people: [{ email: "robin@guests.test" }],
      skipped: { broken: 3, bookingSite: 1, noEmail: 1 },
      toCheck: ["wrote from sam@guests.test", "robin at guests"],
    });
  });

  it("loses nobody to a stray quote mark", () => {
    const csv =
      'Name,Email\nBoat 40" Rob,rob@guests.test\n"Dana,dana@guests.test\nSam,sam@guests.test';
    expect(optOut(csv)).toEqual(["dana@guests.test", "rob@guests.test", "sam@guests.test"]);
    // Two stray ones look like a quoted cell with the rows between them inside it.
    const two =
      'Name,Email\n"Dana,dana@guests.test\nSam,sam@guests.test\nRob" Smith,rob@guests.test';
    expect(optOut(two)).toEqual(["dana@guests.test", "rob@guests.test", "sam@guests.test"]);
    for (const mode of ["ADD", "OPT_OUT"] as const) expect(read(two, mode).rows).toBe(3);
    expect(emails(two)).toHaveLength(3);
  });
});

describe("parseCsv", () => {
  it("reads quoted cells, doubled quotes and line breaks inside them", () => {
    expect(parseCsv('a,"b, ""c""\r\nd", "e"\r\n\r\n"",f')).toEqual([
      ["a", 'b, "c"\r\nd', "e"],
      ["", "f"],
    ]);
  });

  it("keeps a note on several lines whole, an address in it and all", () => {
    expect(parseCsv('"Met at the show\nsam@guests.test, call first" ,x\ny,z')).toEqual([
      ["Met at the show\nsam@guests.test, call first ", "x"],
      ["y", "z"],
    ]);
    // A quote inside it that wasn't doubled is only text.
    expect(parseCsv('"Rob "the boat" Shore",x')).toEqual([['Rob the boat" Shore"', "x"]]);
  });

  it("takes a quote that never closes as text", () => {
    expect(parseCsv('5",x\n"y,z\nw,""')).toEqual([
      ['5"', "x"],
      ['"y', "z"],
      ["w", ""],
    ]);
    expect(parseCsv('"')).toEqual([['"']]);
  });
});

describe("checkImportAddress", () => {
  it("fixes the usual typos, the same for both kinds of file", () => {
    for (const mode of ["ADD", "OPT_OUT"] as const) {
      expect(checkImportAddress(" mailto:Not.A.Person@gmial.com, ", mode)).toEqual({
        ok: true,
        email: "not.a.person@gmail.com",
      });
    }
  });

  it("never takes two words, or a list, for one address", () => {
    for (const typed of ["john,smith@guests.test", "john:smith@guests.test", "a b@guests.test"]) {
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        expect(checkImportAddress(typed, mode), typed).toEqual({ ok: false, reason: "broken" });
      }
    }
  });

  it("reads its own answer back unchanged, so the server agrees with the browser", () => {
    for (const mode of ["ADD", "OPT_OUT"] as const) {
      const once = checkImportAddress("Robin@Guests.test", mode);
      expect(once.ok && checkImportAddress(once.email, mode)).toEqual(once);
    }
  });

  it("leaves out a booking site's address and a stand-in, whichever the file", () => {
    for (const mode of ["ADD", "OPT_OUT"] as const) {
      expect(checkImportAddress("abc@guest.airbnb.com", mode)).toMatchObject({
        reason: "bookingSite",
      });
      expect(checkImportAddress("captain-1@kos.placeholder", mode)).toMatchObject({
        reason: "broken",
      });
    }
  });
});

describe("readRows", () => {
  it("reads a CSV saved as UTF-8 or by Excel on Windows, accents and all", () => {
    const csv = "Name,Email\nJosé,jose@guests.test\n";
    const windows = Uint8Array.from(csv, (ch) => ch.charCodeAt(0));
    for (const file of [bytes(csv), bytes(`\uFEFF${csv}`), windows]) {
      expect(readRows(file)).toEqual({
        ok: true,
        rows: [
          ["Name", "Email"],
          ["José", "jose@guests.test"],
        ],
      });
    }
  });

  it("says what's wrong with a file it can't use", () => {
    const why = (file: Uint8Array) => {
      const out = readRows(file);
      return out.ok ? null : out.message;
    };
    expect(why(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14]))).toMatch(/Excel file/);
    expect(why(bytes("\n\n"))).toBe("This file is empty.");
    expect(why(bytes("Name,Phone\nRobin,555-0100"))).toBe(
      "There are no email addresses in this file."
    );
    const long = Array.from({ length: 20_002 }, (_, i) => `g${i}@guests.test`).join("\n");
    expect(why(bytes(long))).toMatch(/more than 20,000 rows/);
  });
});
