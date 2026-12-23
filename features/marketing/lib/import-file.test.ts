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

  it("names the columns it read, by letter where a file has no heading", () => {
    expect(
      read("First Name,Last Name,Email Address,DOB\nRobin,Shore,robin@guests.test,1980-01-02")
        .columns
    ).toEqual({ email: "Email Address", names: ["First Name", "Last Name"], birthday: "DOB" });
    expect(read("Customer,Email\nSam Van Dyke,sam@guests.test").columns).toEqual({
      email: "Email",
      names: ["Customer"],
      birthday: null,
    });
    expect(read("Robin,robin@guests.test\nDana,dana@guests.test").columns).toEqual({
      email: "Column B",
      names: [],
      birthday: null,
    });
    const wide = `${",".repeat(27)}robin@guests.test`;
    expect(read(wide).columns.email).toBe("Column AB");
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
    // Among people who asked to stop, only the tagged one did: an unsubscribe can't be undone here.
    expect(read(csv, "OPT_OUT")).toMatchObject({
      people: [{ email: "robin@guests.test" }],
      skipped: { notMarkedOut: 2 },
      readFrom: ["Tags"],
    });
  });

  it("never passes over a tag, a note or a status that mentions it in other words", () => {
    const file = (heading: string, cell: string) =>
      read(`Email,${heading}\nrobin@guests.test,"${cell}"\ndana@guests.test,boat show`);
    for (const cell of ["boat show, unsubscribe", "Opt-out", "vip; opt out", "opted out"]) {
      expect(file("Tags", cell), cell).toMatchObject({
        people: [{ email: "dana@guests.test" }],
        skipped: { askedOut: 1 },
      });
    }
    for (const [heading, cell] of [
      ["Status", "Spam complaint"],
      ["Contact status", "Unsubscribed by contact"],
      ["Tags", "unsub 2024"],
      ["Notes", "Asked us not to email"],
      ["Comments", "Please don't contact"],
    ]) {
      expect(file(heading, cell), `${heading}: ${cell}`).toMatchObject({
        people: [{ email: "dana@guests.test" }],
        unreadAnswers: [{ email: "robin@guests.test", answer: cell }],
        readFrom: [heading],
      });
    }
    // A remark beside a few doesn't make a list of people who asked to stop a marked one.
    const asked = "Email,Notes\nrobin@guests.test,Asked us not to email\ndana@guests.test,";
    expect(emails(asked, "OPT_OUT")).toEqual(["robin@guests.test", "dana@guests.test"]);
    for (const [heading, cell] of [
      ["Notes", "Not sure about the date, email the captain"],
      ["Trip status", "Completed"],
      ["Tags", "vip, spa day"],
    ]) {
      expect(file(heading, cell).people, `${heading}: ${cell}`).toHaveLength(2);
    }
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

  it("takes a column for one only when its cells are yes or no, and it's about what they want", () => {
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

  /** guest0, guest1… with these cells under `heading`, one each. */
  const answered = (heading: string, cells: string[]) =>
    [`Email,${heading}`, ...cells.map((cell, i) => `guest${i}@guests.test,${cell}`)].join("\n");
  const guests = (...ids: number[]) => ids.map((i) => `guest${i}@guests.test`);

  it("reads 1,000 answers past one odd cell, and hands that person to staff", () => {
    const cells: string[] = Array.from({ length: 1000 }, (_, i) => (i % 10 === 3 ? "No" : "Yes"));
    cells[500] = "Unknown";
    const csv = answered("Email Marketing", cells);
    const added = read(csv);
    expect(added.people).toHaveLength(899);
    expect(added.people.map((p) => p.email)).not.toContain("guest3@guests.test");
    expect(added.skipped).toMatchObject({ askedOut: 100 });
    const unsubscribed = read(csv, "OPT_OUT");
    expect(unsubscribed.people).toHaveLength(100);
    expect(unsubscribed.skipped).toMatchObject({ notMarkedOut: 899 });
    for (const out of [added, unsubscribed]) {
      expect(out.unreadAnswers).toEqual([{ email: "guest500@guests.test", answer: "Unknown" }]);
      expect(out.readFrom).toEqual(["Email Marketing"]);
      const skipped = SKIP_REASONS.reduce((n, r) => n + out.skipped[r], 0);
      expect(out.people.length + skipped + out.unreadAnswers.length).toBe(out.rows);
    }
  });

  it("goes by a no however many cells it can't read, and holds those people back, both ways", () => {
    const files: [heading: string, cells: string[], ins: number[], outs: number[]][] = [
      [
        "Email Marketing",
        ["Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Unknown", "Unknown"],
        [0, 1, 2, 3, 4, 5],
        [6, 7],
      ],
      [
        "Email Marketing Status",
        ["Accepted", "Accepted", "Declined", "No", "Pending", "Pending"],
        [0, 1],
        [2, 3],
      ],
      // Mostly blank, with one odd note among the few answers.
      ["Mailing list", ["", "", "", "", "No", "No", "ask his wife"], [0, 1, 2, 3], [4, 5]],
      ["Marketing", ["Yes", "Opt out", "call first", "?"], [0], [1]],
      ["Subscribed", ["Yes", "Yes", "No", "No thanks", "Refused", "Hmm"], [0, 1], [2, 3, 4]],
    ];
    for (const [heading, cells, ins, outs] of files) {
      const csv = answered(heading, cells);
      const rest = guests(...cells.keys()).filter((g) => !guests(...ins, ...outs).includes(g));
      expect(emails(csv), heading).toEqual(guests(...ins));
      expect(emails(csv, "OPT_OUT"), heading).toEqual(guests(...outs));
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        const out = read(csv, mode);
        expect(
          out.unreadAnswers.map((u) => u.email),
          heading
        ).toEqual(rest);
        expect(out, heading).toMatchObject({ readFrom: [heading], unreadColumns: [] });
      }
    }
  });

  it("unsubscribes nobody on a guess when the only marks in a file can't be read", () => {
    const csv = answered("Subscribed", ["Yes", "Yes", "Nah"]);
    expect(read(csv, "OPT_OUT")).toMatchObject({
      people: [],
      skipped: { notMarkedOut: 2 },
      unreadAnswers: [{ email: "guest2@guests.test", answer: "Nah" }],
    });
  });

  it("reads a no with a word or a remark after it, and leaves one that takes it back to staff", () => {
    for (const no of ["No.", "no thanks", '"No, thanks"', "No thank you!", "No - asked in March"]) {
      expect(yesNo("Subscribed", no, "Yes please").added, no).toEqual(["dana@guests.test"]);
      expect(yesNo("Subscribed", no).unsubscribed, no).toEqual(["robin@guests.test"]);
    }
    expect(yesNo("Subscribed", "No", '"Yes, at the boat show"').added).toHaveLength(1);
    for (const either of ["No answer", "Not sure", '"Yes, but only texts"', "No - ok by email"]) {
      const out = read(answered("Subscribed", ["Yes", either]));
      expect(out.unreadAnswers, either).toHaveLength(1);
      expect(out.people, either).toHaveLength(1);
    }
    // Under a heading that asks the other way round, it may be a no to either.
    expect(read(answered("Do not contact", ['"No, he asked"', "yes"]), "OPT_OUT")).toMatchObject({
      people: [{ email: "guest1@guests.test" }],
      unreadAnswers: [{ email: "guest0@guests.test" }],
    });
  });

  it("takes the day they answered for a yes, and any text where the column says when or how", () => {
    for (const day of ["2026-01-02 10:00:00", "1/2/26", '"Jan 2, 2026"', "2 January 2026"]) {
      expect(yesNo("Subscribed", "No", day).added, day).toEqual(["dana@guests.test"]);
      expect(yesNo("No marketing emails", day, "No").added, day).toEqual(["dana@guests.test"]);
    }
    const both = ["robin@guests.test", "dana@guests.test"];
    expect(yesNo("Subscribed", "2026-01-02", "2026-01-03").added).toEqual(both);
    expect(yesNo("Opt-in source", "Website", "Boat show").added).toEqual(both);
    expect(yesNo("OPTIN_IP", "203.0.113.4", "203.0.113.5").added).toEqual(both);
  });

  it("holds the file when a column about email can't be read, and names it", () => {
    for (const [heading, cells] of [
      ["Subscribed / Unsubscribed", ["Yes", "No"]],
      ["Email opt in/out", ["x", ""]],
      ["Marketing emails (No = unsubscribed)", ["No", "Yes"]],
      ["Email Marketing", ["Level 1", "Level 2"]],
      ["Newsletter", ["Weekly", "Whatever"]],
      ["Newsletter and texts", ["Yes", "No"]],
    ] as const) {
      const csv = answered(heading, [...cells]);
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        expect(read(csv, mode), heading).toMatchObject({
          rows: 2,
          people: [],
          unreadAnswers: [],
          readFrom: [],
          unreadColumns: [heading],
        });
      }
    }
    // Its cells may say it themselves, and an empty one says nothing to hold.
    const status = answered("Subscribed/Unsubscribed", ["Subscribed", "Unsubscribed", "Pending"]);
    expect(read(status)).toMatchObject({
      people: [{ email: "guest0@guests.test" }],
      skipped: { askedOut: 1 },
      unreadAnswers: [{ answer: "Pending" }],
      unreadColumns: [],
    });
    expect(emails(answered("Email Marketing", ["", "N/A"]))).toHaveLength(2);
  });

  it("reads in and out, in any case, and never adds anyone it marks as out", () => {
    const cells = ["In", "Out", "OUT", "in", "", "oUt.", "In/Out", "Out since March"];
    for (const heading of [
      "Email in/out",
      "News in/out",
      "In/Out",
      "IN_OUT",
      "Email opt in/out",
      "Emails",
      "Mailing list",
      "Email Marketing",
    ]) {
      const csv = answered(heading, cells);
      expect(emails(csv), heading).toEqual(guests(0, 3, 4));
      expect(read(csv).skipped, heading).toMatchObject({ askedOut: 3 });
      expect(emails(csv, "OPT_OUT"), heading).toEqual(guests(1, 2, 5));
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        expect(read(csv, mode), heading).toMatchObject({
          unreadAnswers: [
            { email: "guest6@guests.test", answer: "In/Out" },
            { email: "guest7@guests.test", answer: "Out since March" },
          ],
          readFrom: [heading],
          unreadColumns: [],
        });
      }
    }
    // One marked and the rest blank, and an address typed in the column by mistake.
    expect(emails(answered("In/Out", ["", "out", ""]))).toEqual(guests(0, 2));
    expect(emails(answered("Email in/out", ["out", "sam@guests.test"]))).toEqual([]);
    for (const heading of ["Emails", "Email list", "Email status"]) {
      const csv = answered(heading, ["In", "Out", "Out", "sam@guests.test"]);
      expect(emails(csv), heading).toEqual(guests(0));
      expect(emails(csv, "OPT_OUT"), heading).toEqual(guests(1, 2));
    }
  });

  it("lists an out for review where the heading doesn't say out of what", () => {
    for (const heading of ["Status", "Contact status", "List", "On list", "Contact", "Comms"]) {
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        expect(read(answered(heading, ["In", "Out", "Completed"]), mode), heading).toMatchObject({
          people: mode === "ADD" ? guests(0, 2).map((email) => ({ email })) : [],
          unreadAnswers: [{ email: "guest1@guests.test", answer: "Out" }],
        });
      }
    }
  });

  it("holds a file whose in/out column doesn't say which", () => {
    for (const heading of ["Email in/out", "News in/out", "In/Out"]) {
      for (const cells of [
        ["Yes", "No"],
        ["x", ""],
        ["", "Out since March"],
        ["In/Out", "In/Out"],
        ["1/2/2026", ""],
      ]) {
        expect(read(answered(heading, cells)), `${heading}: ${cells}`).toMatchObject({
          people: [],
          unreadColumns: [heading],
        });
      }
      expect(emails(answered(heading, ["", "N/A"])), heading).toHaveLength(2);
    }
  });

  it("doesn't take a plain in for a yes under a heading that asks who is out", () => {
    for (const heading of ["Do not contact", "Unsubscribed", "No marketing emails"]) {
      expect(read(answered(heading, ["In", "Out", ""])), heading).toMatchObject({
        people: [{ email: "guest2@guests.test" }],
        skipped: { askedOut: 1 },
        unreadAnswers: [{ email: "guest0@guests.test", answer: "In" }],
      });
    }
    expect(read(answered("Unsubscribe list: in/out", ["In", "Out"]))).toMatchObject({
      people: [],
      unreadColumns: ["Unsubscribe list: in/out"],
    });
    // A boat is out, and a trip checked in.
    expect(emails(answered("Trip status", ["In", "Out"]))).toHaveLength(2);
    expect(emails(answered("Check in/out", ["In", "Out"]))).toHaveLength(2);
  });

  it("never takes a column of addresses, or a total under the list, for answers", () => {
    const csv = [
      "Email,Secondary email,Newsletter email,Mailing list",
      "robin@guests.test,no,robin@guests.test,1",
      "dana@guests.test,dana.home@guests.test,,1",
      "sam@guests.test,no,sam@guests.test,0",
      "Total,,,2",
    ].join("\n");
    expect(read(csv)).toMatchObject({
      people: [{ email: "robin@guests.test" }, { email: "dana@guests.test" }],
      skipped: { askedOut: 1, broken: 1 },
      readFrom: ["Mailing list"],
      unreadColumns: [],
    });
  });

  it("does it for every heading it knows, and one that asks the other way round", () => {
    const yeses = Array.from({ length: 12 }, () => "Yes");
    for (const heading of [
      "Subscribed",
      "Accepts Email Marketing",
      "Email consent",
      "Newsletter",
    ]) {
      const out = read(answered(heading, ["No", "Unknown", ...yeses]));
      expect(out.people, heading).toHaveLength(12);
      expect(out.unreadAnswers, heading).toEqual([
        { email: "guest1@guests.test", answer: "Unknown" },
      ]);
    }
    const round = answered("No marketing emails", ["No", "Unknown", ...yeses]);
    expect(emails(round)).toEqual(guests(0));
    expect(emails(round, "OPT_OUT")).toHaveLength(12);
    expect(read(round).unreadAnswers).toHaveLength(1);
    // The heading has to be one: a waiver's own question isn't.
    expect(emails(answered("Been on a boat before", ["No", "Unknown", ...yeses]))).toHaveLength(14);
  });

  it("reads opted out and declined as a no, and their opposites as a yes", () => {
    for (const [no, yes] of [
      ["Opt out", "Opt in"],
      ["opt-out", "opt-in"],
      ["Opted out", "Opted in"],
      ["OPTED-OUT", "Opted-in"],
      ["Declined", "Accepted"],
      ["Unsubscribed", "Subscribed"],
    ]) {
      for (const heading of ["Email Marketing", "Accepts Email Marketing", "Marketing status"]) {
        const out = yesNo(heading, no, yes);
        expect(out.added, `${heading}: ${no}`).toEqual(["dana@guests.test"]);
        expect(out.unsubscribed, `${heading}: ${no}`).toEqual(["robin@guests.test"]);
      }
      expect(yesNo("Email Marketing", no, "Yes").added, no).toEqual(["dana@guests.test"]);
    }
    expect(yesNo("Email opt out", "Opt out", "Opt in").added).toEqual(["dana@guests.test"]);
    // A trip or a quote can be declined too.
    expect(yesNo("Quote status", "Declined", "Accepted").added).toHaveLength(2);
  });

  it("still leaves a column that counts emails alone", () => {
    const counts = Array.from({ length: 20 }, (_, i) => (i === 7 ? "12" : String(i % 2)));
    expect(emails(answered("Emails", counts))).toHaveLength(20);
    expect(read(answered("Emails", counts)).readFrom).toEqual([]);
  });

  it("holds back someone it can't read in one row, and goes by a no in another", () => {
    const yeses = Array.from({ length: 30 }, () => "Yes");
    const csv = `${answered("Email Marketing", yeses)}\nguest1@guests.test,Unknown\nguest2@guests.test,?\nguest2@guests.test,No`;
    const out = read(csv);
    expect(out.unreadAnswers).toEqual([{ email: "guest1@guests.test", answer: "Unknown" }]);
    expect(out.skipped).toMatchObject({ askedOut: 3, repeat: 1 });
    expect(out.people).toHaveLength(28);
    expect(read(csv, "OPT_OUT")).toMatchObject({
      people: [{ email: "guest2@guests.test" }],
      unreadAnswers: [{ email: "guest1@guests.test", answer: "Unknown" }],
    });
  });

  it("names each column it read who said no from, and no other", () => {
    const csv = [
      "Email,Trip status,Email  Marketing ,DND,Tags,Opt-in date",
      "robin@guests.test,Completed,No,false,vip,2026-01-02",
      'dana@guests.test,Cancelled,Yes,false,"vip, opted out",2026-01-03',
      "sam@guests.test,Completed,Yes,false,,",
    ].join("\n");
    expect(read(csv)).toMatchObject({
      people: [{ email: "sam@guests.test" }],
      readFrom: ["Email Marketing", "DND", "Tags"],
    });
    expect(read("Email,Notes\nrobin@guests.test,no").readFrom).toEqual([]);
    // Nobody marked: everyone in a list of people who asked goes, so it went by no column.
    expect(read(answered("Email Marketing", ["Yes", "Yes"]), "OPT_OUT").readFrom).toEqual([]);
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

describe("a file with something above its headings", () => {
  const body = "Email,Name,Email Marketing\nrobin@guests.test,Robin,Yes\ndana@guests.test,Dana,No";

  it("finds the headings under a title, and leaves the title out of the count", () => {
    for (const above of [
      "KOS list 2024,,",
      "KOS email list,2024,\n,,\nExported,1/2/2026,by Sam",
      "Exported by sam@example.com,,",
      "sep=,",
    ]) {
      const csv = `${above}\n${body}`;
      const added = read(csv);
      expect(added, above).toMatchObject({
        people: [{ email: "robin@guests.test", firstName: "Robin" }],
        readFrom: ["Email Marketing"],
        skipped: { askedOut: 1 },
      });
      expect(emails(csv, "OPT_OUT"), above).toEqual(["dana@guests.test"]);
    }
    expect(read(`KOS list 2024,,\n${body}`)).toMatchObject({ rows: 2, skipped: { broken: 0 } });
  });

  it('finds them when none of them is just "Email", and when the first people have no address', () => {
    const csv =
      "KOS list 2024,,\nClient,Contact,Subscribed\nSam,,\nRobin,robin@guests.test,Yes\nDana,dana@guests.test,No";
    expect(read(csv)).toMatchObject({
      rows: 3,
      people: [{ email: "robin@guests.test", firstName: "Robin" }],
      skipped: { noEmail: 1, askedOut: 1 },
    });
  });

  it("never loses someone who stands above them", () => {
    expect(emails(`sam@guests.test,Sam,\n${body}`)).toEqual([
      "sam@guests.test",
      "robin@guests.test",
    ]);
    // "Email" as an answer isn't the heading.
    expect(read("robin@guests.test,Email\n,Email\ndana@guests.test,Text").rows).toBe(3);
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

  it("reads an address with quotes, marks or nothing visible around it, both ways", () => {
    for (const typed of [
      "'rob@guests.test'",
      "'rob@guests.test",
      "`rob@guests.test`",
      "\u201crob@guests.test\u201d",
      "\u00abrob@guests.test\u00bb",
      "rob@guests.test*",
      "* rob@guests.test",
      "- rob@guests.test",
      "\u2022rob@guests.test",
      '="rob@guests.test"',
      "rob@guests.test?",
      "rob@guests.test -",
      "(rob@guests.test).",
      "rob\u200b@guests.test",
      "\u200erob@guests.test\u200b",
      "\ufeffrob@gue\u00adsts.test",
      "\u00a0rob@guests.test\u00a0",
      "'rob@guests.test' <rob@guests.test>",
      "Rob Shore <'rob@guests.test'>",
    ]) {
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        const out = read(`Name,Email\nRob,${typed}\nDana,dana@guests.test`, mode);
        expect(
          out.people.map((p) => p.email),
          typed
        ).toEqual(["rob@guests.test", "dana@guests.test"]);
        expect(out, typed).toMatchObject({ toCheck: [], mistyped: [] });
      }
    }
    // Two in one cell, each in quotes, whatever stands between them.
    for (const typed of [
      "\"'rob@guests.test', 'dana@guests.test'\"",
      "rob@guests.test / dana@guests.test",
    ]) {
      expect(emails(`Email\n${typed}`), typed).toEqual(["rob@guests.test", "dana@guests.test"]);
    }
  });

  it("keeps the punctuation an address does have", () => {
    for (const typed of ["_rob_@guests.test", "o'brien@guests.test", "rob+kos@guests.test"]) {
      for (const mode of ["ADD", "OPT_OUT"] as const) {
        expect(emails(`Email\n'${typed}'`, mode)).toEqual([typed]);
      }
    }
  });

  it("unsubscribes an address that looks mistyped, and has staff look at it", () => {
    const csv =
      "Email\nrob@guests.test2\njosé@guests.test\nsam@guests..test\nx@mailinator.com\ndana@guests.test";
    const out = read(csv, "OPT_OUT");
    expect(out.people).toHaveLength(5);
    expect(out.mistyped).toEqual(["rob@guests.test2", "josé@guests.test", "sam@guests..test"]);
    expect(out.toCheck).toEqual([]);
    expect(read(csv)).toMatchObject({
      people: [{ email: "dana@guests.test" }],
      skipped: { broken: 3, throwaway: 1 },
      mistyped: [],
    });
    // Only from the rows that asked.
    const marked = "Email,Unsubscribed\nrob@guests.test2,no\nsam@guests.test2,yes";
    expect(read(marked, "OPT_OUT").mistyped).toEqual(["sam@guests.test2"]);
  });

  it("lists an email cell it can't read even when the row has a good address elsewhere", () => {
    const csv = [
      "Email,Secondary email",
      "robin at guests,robin.home@guests.test",
      "dana smith@guests.test,dana.home@guests.test",
      "n/a,sam@guests.test",
      ",lee@guests.test",
    ].join("\n");
    expect(read(csv, "OPT_OUT")).toMatchObject({
      people: [
        { email: "robin.home@guests.test" },
        { email: "dana.home@guests.test" },
        { email: "sam@guests.test" },
        { email: "lee@guests.test" },
      ],
      toCheck: ["robin at guests", "dana smith@guests.test"],
    });
  });

  it("lists what it can't read in a row whose answer it can't read either", () => {
    const rows = Array.from({ length: 20 }, (_, i) => `guest${i}@guests.test,No`);
    const csv = ["Email,Email Marketing", ...rows, "john smith@guests.test,Unknown"].join("\n");
    expect(read(csv, "OPT_OUT").toCheck).toEqual(["john smith@guests.test"]);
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
      for (const typed of [
        "Robin@Guests.test",
        "'rob@guests.test'",
        "sam@guests.test*",
        "sam\u200b@guests.test",
        "- mailto:'sam@guests.test'.",
        "_sam_@guests.test_",
        "'sam@gmial.com'",
        "sam@guests.con*",
        "José@guests.test",
        "SAM@guests.test2",
        "x@mailinator.com",
      ]) {
        const once = checkImportAddress(typed, mode);
        if (mode === "OPT_OUT") expect(once.ok, typed).toBe(true);
        if (once.ok) expect(checkImportAddress(once.email, mode), typed).toEqual(once);
      }
    }
  });

  it("takes only punctuation for no address, and never cuts one out of a link or a handle", () => {
    for (const mode of ["ADD", "OPT_OUT"] as const) {
      expect(checkImportAddress(" - ", mode)).toEqual({ ok: false, reason: "noEmail" });
      expect(checkImportAddress("\u200b", mode)).toEqual({ ok: false, reason: "noEmail" });
      expect(checkImportAddress("@sam@guests.test", mode)).toEqual({ ok: false, reason: "broken" });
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
    expect(why(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14]))).toBe(
      "Excel files can't be imported. Save the file as CSV, then select it again."
    );
    expect(why(bytes("\n\n"))).toBe("This file is empty. Select another file.");
    expect(why(bytes("Name,Phone\nRobin,555-0100"))).toBe(
      "No email addresses found in this file. Select another file."
    );
    const long = Array.from({ length: 20_002 }, (_, i) => `g${i}@guests.test`).join("\n");
    expect(why(bytes(long))).toMatch(/more than 20,000 rows/);
  });
});
