import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Campaign, CampaignOffer } from "@/features/marketing/marketing.types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("@/features/marketing/marketing.actions", () => ({}));
vi.mock("@/features/marketing/welcome.actions", () => ({}));

const { DraftCampaign } = await import("./DraftCampaign");
const { SentCampaign } = await import("./SentCampaign");
const { WelcomeScreen } = await import("./WelcomeScreen");
const { AdminAccessProvider } = await import("@/shared/admin/components/AdminAccess");

// Noon on Tue, Dec 22, 2026 in Miami.
const NOW = new Date("2026-12-22T17:00:00Z");

const HOLIDAY: CampaignOffer = {
  id: "00000000-0000-4000-8000-000000000002",
  code: "HOLIDAY",
  name: "Holiday 2026",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-20T05:00:00Z"),
  endsAt: new Date("2027-01-05T04:59:59Z"),
  status: "LIVE",
};

const campaign = (o: Partial<Campaign> = {}): Campaign => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "",
  subject: "Sail into the new year",
  audience: "ALL",
  status: "DRAFT",
  imageUrl: null,
  offerCode: null,
  plannedFor: null,
  scheduledAt: null,
  sentAt: null,
  recipientCount: null,
  results: null,
  updatedAt: NOW,
  previewText: "",
  heading: "A calm start",
  body: "Hi {{first_name}}, [pick a boat](https://www.kosyachts.com)",
  buttonLabel: null,
  buttonUrl: null,
  resendBroadcastId: null,
  offerId: null,
  offer: null,
  ...o,
});

const audiences = [{ value: "ALL", label: "Everyone", size: 4790 }];
const from = "KOS Yachts <marketing@example.com>";
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

function draft(o: Partial<Parameters<typeof DraftCampaign>[0]> = {}): string {
  return renderToStaticMarkup(
    <DraftCampaign
      campaign={campaign()}
      audiences={audiences}
      offers={[HOLIDAY]}
      madeOfferId={null}
      pending={0}
      pendingRemovals={0}
      mailingAddress="1 Harbor Way, Miami, FL 33101"
      canEditAddress={false}
      from={from}
      testAddressesOnly={false}
      myEmail="robin@example.com"
      myFirstName="Robin"
      readAt={NOW}
      {...o}
    />
  );
}

describe("a draft", () => {
  it("is four steps, and says Review and send once they're all done", () => {
    const text = words(draft());
    for (const step of ["Who gets it", "Offer", "The email", "When it goes"]) {
      expect(text).toContain(`, done: ${step}`);
    }
    expect(text).toContain("4,790 people");
    expect(text).toContain("4 of 4 done Saved Review and send");
  });

  it("names the next thing to do, and has no orange block for a blank", () => {
    const html = draft({ campaign: campaign({ subject: "", heading: "", body: "" }) });
    expect(words(html)).toContain("Step 3, not done: The email Add a subject line.");
    expect(words(html)).toContain("3 of 4 done Saved Next: add a subject");
    expect(html).not.toContain('data-tone="warning"');
  });

  it("isn't ready as a holiday offer with no offer in it", () => {
    const text = words(draft({ campaign: campaign({ body: "Come out with us." }) }));
    expect(text).toContain("3 of 4 done Saved Next: add an offer or a button");
  });

  it("sends an empty mailing list to where people are added", () => {
    const nobody = [{ value: "ALL", label: "Everyone", size: 0 }];
    expect(words(draft({ audiences: nobody }))).toContain("Next: add people");
    const some = [...nobody, { value: "news", label: "News page", size: 3 }];
    expect(words(draft({ audiences: some }))).toContain("Next: pick another list");
  });

  it("opens on its planned day and asks for the time", () => {
    const text = words(draft({ campaign: campaign({ plannedFor: "2026-12-26" }) }));
    expect(text).toContain("Sat, Dec 26");
    expect(text).toContain("Next: pick a time");
  });

  it("keeps an offer that ended in the list, and says to change it", () => {
    const old = { ...HOLIDAY, id: "00000000-0000-4000-8000-000000000003", code: "FALL" };
    const ended: CampaignOffer = {
      ...old,
      endsAt: new Date("2026-12-01T04:59:59Z"),
      status: "ENDED",
    };
    const html = draft({ campaign: campaign({ offerId: ended.id, offer: ended }) });
    expect(words(html)).toContain("FALL ended on Nov 30. Pick another offer");
    expect(words(html)).toContain("Change the offer");
    expect(html).toMatch(/id="offer"[^>]*checked=""[^>]*|checked=""[^>]*id="offer"/);
  });

  it("leaves the address to a super admin, with no button that can't help", () => {
    const text = words(draft({ mailingAddress: null }));
    expect(text).toContain("A super admin needs to add the mailing address.");
    expect(text).not.toContain("Next:");
    expect(text).not.toContain("Add the address");
    expect(words(draft({ mailingAddress: null, canEditAddress: true }))).toContain(
      "Add the address"
    );
  });

  it("offers a new offer only to who may make one", () => {
    expect(words(draft())).not.toContain("Make a new offer");
    const admin = renderToStaticMarkup(
      <AdminAccessProvider roles={["admin"]}>
        <WelcomeScreen
          welcome={{
            onAt: null,
            offer: null,
            sent: 0,
            booked: null,
            offerProblem: null,
            mailingAddress: null,
          }}
          offers={[]}
          canEditAddress={false}
          from={from}
          myFirstName="Robin"
          readAt={NOW}
        />
      </AdminAccessProvider>
    );
    expect(words(admin)).toContain("Make a new offer");
  });
});

function sent(o: Partial<Parameters<typeof SentCampaign>[0]> = {}): string {
  return renderToStaticMarkup(
    <SentCampaign
      campaign={campaign({
        status: "SENT",
        sentAt: new Date("2026-12-21T15:00:00Z"),
        recipientCount: 1204,
        resendBroadcastId: "b_1",
        offerId: HOLIDAY.id,
        offer: HOLIDAY,
        results: {
          delivered: 1188,
          opened: 412,
          clicked: 96,
          bounced: 90,
          complained: 0,
          unsubscribed: 3,
          at: NOW,
        },
      })}
      audiences={audiences}
      sentBy={{ how: "sent", name: "Robin", at: NOW }}
      bookings={{ trips: 9, bookedCents: null, campaigns: 1 }}
      mailingAddress="1 Harbor Way, Miami, FL 33101"
      from={from}
      myFirstName="Robin"
      now={NOW}
      {...o}
    />
  );
}

describe("a campaign that went out", () => {
  it("leads with the outcome, and sees no dollars it isn't given", () => {
    const text = words(sent());
    expect(text).toContain("Sent Mon, Dec 21, 10:00 AM ET to Everyone, by Robin");
    expect(text).toContain("9 trips booked with HOLIDAY.");
    expect(text).toContain("Copy and send again");
    expect(text).not.toContain("$");
  });

  it("says when too many addresses don't work, and what to do", () => {
    const text = words(sent());
    expect(text).toContain("Leave old lists out of the next one.");
    expect(text).toContain("Addresses that don't work 90 Too many");
    expect(text).toContain("Marked as spam 0 Fine");
  });

  it("can be cancelled while it's scheduled, unless nobody knows that it is", () => {
    const scheduled = campaign({
      status: "SCHEDULED",
      scheduledAt: new Date("2026-12-26T15:00:00Z"),
      recipientCount: 1204,
      resendBroadcastId: "b_1",
    });
    const text = words(sent({ campaign: scheduled, bookings: null }));
    expect(text).toContain("Cancel schedule");
    expect(text).toContain("Goes out Sat, Dec 26, 10:00 AM ET to about 1,204 people.");
    const lost = words(
      sent({ campaign: { ...scheduled, resendBroadcastId: null }, bookings: null })
    );
    expect(lost).not.toContain("Cancel schedule");
    expect(lost).toContain("look for it under Broadcasts in Resend");
  });
});

describe("the welcome email", () => {
  const welcome = (o: Partial<Parameters<typeof WelcomeScreen>[0]["welcome"]> = {}) =>
    renderToStaticMarkup(
      <WelcomeScreen
        welcome={{
          onAt: new Date("2026-12-20T17:00:00Z"),
          offer: HOLIDAY,
          sent: 84,
          booked: 5,
          offerProblem: null,
          mailingAddress: "1 Harbor Way, Miami, FL 33101",
          ...o,
        }}
        offers={[HOLIDAY]}
        canEditAddress
        from={from}
        myFirstName="Robin"
        readAt={NOW}
      />
    );

  it("says it's on, what it brought in, and shows the code as people get it", () => {
    const html = welcome();
    expect(words(html)).toContain("On Since Sun, Dec 20");
    expect(words(html)).toContain("84 people got it. 5 of them booked with HOLIDAY.");
    expect(words(html)).toContain("Turn it off");
    expect(html).toContain("Book with HOLIDAY");
  });

  it("isn't going out without the address, even while it's on", () => {
    expect(words(welcome({ mailingAddress: null }))).toContain(
      "It isn't going out. Add the company's mailing address."
    );
  });

  it("shows the email without a code that doesn't work, and says to change it", () => {
    const html = welcome({ offerProblem: "HOLIDAY is turned off. Pick another offer, or none." });
    expect(html).not.toContain("Book with HOLIDAY");
    expect(words(html)).toContain("Change the offer");
  });
});
