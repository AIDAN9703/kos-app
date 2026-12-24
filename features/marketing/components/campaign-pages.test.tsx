import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WELCOME_WORDS } from "@/features/marketing/domain/welcome-email";
import type { Campaign, CampaignOffer } from "@/features/marketing/marketing.types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("@/features/marketing/marketing.actions", () => ({}));
vi.mock("@/features/marketing/welcome.actions", () => ({}));
vi.mock("@/features/marketing/social-posts.actions", () => ({}));
vi.mock("@/features/marketing/studio.actions", () => ({}));
vi.mock("@/features/marketing/social-shares.actions", () => ({}));

const { DraftCampaign } = await import("./DraftCampaign");
const { SentCampaign } = await import("./SentCampaign");
const { WelcomeScreen } = await import("./WelcomeScreen");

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
  failedSend: null,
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
  textBody: "",
  textRecipientCount: null,
  textDueAt: null,
  textFinishedAt: null,
  ...o,
});

const audiences = [{ value: "ALL", label: "All subscribers", size: 4790, ready: 4790, texts: 120 }];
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
      posts={[]}
      pending={0}
      pendingRemovals={0}
      mailingAddress="1 Harbor Way, Miami, FL 33101"
      canEditAddress={false}
      from={from}
      testAddressesOnly={false}
      smsConnected
      ideaSms={null}
      myEmail="robin@example.com"
      myFirstName="Robin"
      readAt={NOW}
      {...o}
    />
  );
}

describe("a draft", () => {
  it("has the name, the audience and the offer in one panel, then a panel each for the rest", () => {
    const text = words(draft());
    expect(text).toContain("Details Campaign name Internal only. Audience All subscribers (4,790)");
    expect(text).toContain("Unsubscribed contacts are excluded. Promo code No offer Email");
    expect(text).toContain("Schedule Send now Schedule for later Social posts New post");
    expect(text).toContain("All sections complete Saved Review and send");
  });

  it("says the picked offer's terms under it", () => {
    const text = words(draft({ campaign: campaign({ offerId: HOLIDAY.id, offer: HOLIDAY }) }));
    expect(text).toContain("Promo code HOLIDAY 10% off the charter. Ends Jan 4.");
  });

  it("says what's missing at its section and in the bar, with no error or amber block yet", () => {
    const html = draft({ campaign: campaign({ subject: "", heading: "", body: "" }) });
    expect(words(html)).toContain("Email Missing subject line");
    expect(words(html)).toContain("Missing: subject line, headline or body Saved Review and send");
    expect(words(html)).not.toContain("Enter a subject line.");
    expect(html).not.toContain('data-tone="warning"');
  });

  it("isn't ready as a holiday offer with no offer in it", () => {
    const text = words(draft({ campaign: campaign({ body: "Come out with us." }) }));
    expect(text).toContain("Missing: offer or button Saved Review and send");
  });

  it("sends an empty audience to where contacts are added, when no other has anyone", () => {
    const nobody = [{ value: "ALL", label: "All subscribers", size: 0, ready: 0, texts: 0 }];
    const none = words(draft({ audiences: nobody }));
    expect(none).toContain("Details No recipients");
    expect(none).toContain("Add contacts");
    const some = [...nobody, { value: "news", label: "News page", size: 3, ready: 3, texts: 0 }];
    expect(words(draft({ audiences: some }))).not.toContain("Add contacts");
  });

  it("says when its last send reached nobody, until something stops it now", () => {
    const failedSend = new Date("2026-12-23T15:00:00Z");
    const html = draft({ campaign: campaign({ failedSend }) });
    expect(html).toContain('data-tone="warning"');
    expect(words(html)).toContain("Campaign not sent Resend, the email service, couldn't send it");
    expect(words(html)).toContain("Not sent");
    expect(words(draft({ campaign: campaign({ failedSend }), pendingRemovals: 2 }))).not.toContain(
      "Campaign not sent"
    );
    expect(words(draft())).not.toContain("Campaign not sent");
  });

  it("names the people a send now would miss, and stops while Resend has none of them", () => {
    const some = [{ value: "ALL", label: "All subscribers", size: 4790, ready: 4000, texts: 0 }];
    expect(words(draft({ audiences: some, pending: 800 }))).toContain(
      "790 contacts in this audience aren't synced yet and won't receive this campaign."
    );
    const none = [{ value: "ALL", label: "All subscribers", size: 4790, ready: 0, texts: 0 }];
    const text = words(draft({ audiences: none, pending: 4790 }));
    expect(text).toContain("Contacts in this audience aren't synced yet. Sync contacts before");
    expect(text).not.toContain("won't receive this campaign");
  });

  it("opens on its planned day and asks for the time", () => {
    const text = words(draft({ campaign: campaign({ plannedFor: "2026-12-26" }) }));
    expect(text).toContain("Sat, Dec 26");
    expect(text).toContain("Schedule Missing send time");
  });

  it("keeps an offer that ended in the list, and says to change it", () => {
    const old = { ...HOLIDAY, id: "00000000-0000-4000-8000-000000000003", code: "FALL" };
    const ended: CampaignOffer = {
      ...old,
      endsAt: new Date("2026-12-01T04:59:59Z"),
      status: "ENDED",
    };
    const html = draft({ campaign: campaign({ offerId: ended.id, offer: ended }) });
    // Said once, in the amber block: the field is outlined and described by that row.
    expect(words(html).match(/FALL expired on Nov 30\. Select another offer/g)).toHaveLength(1);
    expect(words(html)).toContain("Change offer");
    expect(words(html)).toContain("Details Offer unavailable Campaign name");
    const picker = html.slice(html.indexOf('id="offer"'));
    expect(words(picker)).toMatch(/^[^<]*> FALL /);
    const row = /^[^>]*aria-invalid="true"[^>]*aria-describedby="([^"]+)"/.exec(picker)?.[1];
    expect(words(html.slice(html.indexOf(`<span id="${row}"`)))).toMatch(/^ ?FALL expired/);
    // Nothing is blank, but it isn't ready: the bar only says it's saved.
    expect(words(html)).not.toMatch(/All sections complete|Missing/);
  });

  it("says in Details that contact changes won't make this send, with Sync contacts", () => {
    const waiting = words(draft({ pending: 2 }));
    expect(waiting).toContain(
      "Contacts not synced 2 recent changes aren't included in this send. Sync contacts"
    );
    expect(waiting).toContain("All sections complete");
    // With people to take off, the amber block's button does both.
    const stopped = words(draft({ pending: 2, pendingRemovals: 1 }));
    expect(stopped).toContain("1 contact has to be removed from Resend");
    expect(stopped).not.toContain("Contacts not synced");
    expect(words(draft())).not.toContain("Sync contacts");
  });

  it("leaves the address to a super admin, with no button that can't help", () => {
    const text = words(draft({ mailingAddress: null }));
    expect(text).toContain("A super admin needs to add the mailing address.");
    expect(text).toContain("Missing: mailing address");
    expect(text).not.toContain("Add mailing address");
    expect(words(draft({ mailingAddress: null, canEditAddress: true }))).toContain(
      "Add mailing address"
    );
  });
});

describe("a draft's SMS", () => {
  it("waits for a click, and only once SMS is connected", () => {
    const text = words(draft());
    expect(text).toContain("SMS Add SMS Send a text message with this campaign.");
    expect(text).not.toContain("Send test SMS");
    const off = words(draft({ smsConnected: false }));
    expect(off).toContain("SMS isn't connected yet.");
    expect(off).not.toContain("Add SMS");
  });

  it("shows the text as phones will, its length, and who it reaches when", () => {
    const text = words(
      draft({
        campaign: campaign({
          textBody: "Boats are open this weekend.",
          offerId: HOLIDAY.id,
          offer: HOLIDAY,
        }),
      })
    );
    expect(text).toContain(
      "Preview KOS Yachts: Boats are open this weekend. Use code HOLIDAY by Mon, Jan 4. https://www.kosyachts.com/offer/HOLIDAY Reply STOP to opt out."
    );
    expect(text).toContain("135 characters, 1 message");
    expect(text).toContain(
      "120 SMS subscribers in All subscribers. Sent between 12 PM and 8 PM ET."
    );
    expect(text).toContain("All sections complete");
  });

  it("says nobody gets it when nobody signed up, and still sends the email", () => {
    const nobody = [{ ...audiences[0], texts: 0 }];
    const text = words(
      draft({ audiences: nobody, campaign: campaign({ textBody: "Boats are open." }) })
    );
    expect(text).toContain("No SMS subscribers in All subscribers. Only the email will be sent.");
    expect(text).toContain("All sections complete");
  });

  it("says what's wrong with it as it's typed", () => {
    const html = draft({ campaign: campaign({ textBody: "Book at example.com" }) });
    expect(words(html)).toContain("SMS SMS not ready");
    expect(words(html)).toContain(
      "Remove example.com. Text messages can only link to kosyachts.com."
    );
    expect(html).toMatch(/id="sms-message"[^>]*aria-invalid="true"/);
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
      textResults={null}
      posts={[]}
      mailingAddress="1 Harbor Way, Miami, FL 33101"
      from={from}
      myFirstName="Robin"
      now={NOW}
      {...o}
    />
  );
}

describe("a campaign that went out", () => {
  it("leads with its figures, and sees no dollars it isn't given", () => {
    const text = words(sent());
    expect(text).toContain("Delivered 1,188 of 1,204 recipients");
    expect(text).toContain("Open rate 35% 412 opened");
    expect(text).toContain("Click rate 8% 96 clicked");
    expect(text).toContain("Bookings 9 with HOLIDAY");
    expect(text).toContain("Duplicate");
    expect(text).not.toContain("$");
  });

  it("has its audience, when it went, who sent it and its offer in Details", () => {
    const text = words(sent());
    for (const row of [
      `Audience ${audiences[0].label}`,
      "Sent Mon, Dec 21, 10:00 AM ET",
      "Sent by Robin",
      "Offer HOLIDAY 10% off the charter",
      "Last updated Tue, Dec 22, 12:00 PM ET",
    ]) {
      expect(text).toContain(row);
    }
    expect(words(sent({ sentBy: null }))).not.toContain("Sent by");
  });

  it("says first when too many emails bounced, and what to do", () => {
    const html = sent();
    const text = words(html);
    expect(html.match(/data-tone="warning"/g)).toHaveLength(1);
    expect(text.indexOf("High bounce rate")).toBeLessThan(text.indexOf("Delivered"));
    expect(text).toContain("Exclude older lists from the next campaign.");
    expect(text).toContain("Bounced 90 7% High");
    expect(text).toContain("Spam complaints 0 0% Normal");
    expect(text).toContain("Unsubscribed 3 0.3% Normal");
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
    expect(text).toContain("Scheduled for Sat, Dec 26 10:00 AM ET");
    expect(text).toContain("Estimated recipients 1,204");
    const lost = words(
      sent({ campaign: { ...scheduled, resendBroadcastId: null }, bookings: null })
    );
    expect(lost).not.toContain("Cancel schedule");
    expect(lost).not.toContain("Estimated recipients");
    expect(lost).toContain("Check Broadcasts in Resend");
  });

  it("has its social posts after its details", () => {
    expect(words(sent())).toMatch(/Last updated .* Social posts New post No posts planned\./);
  });

  it("claims no results for one the email service never confirmed, only its bookings", () => {
    const lost = campaign({
      status: "SENT",
      sentAt: new Date("2026-12-21T15:00:00Z"),
      recipientCount: 1204,
      offerId: HOLIDAY.id,
      offer: HOLIDAY,
    });
    const text = words(sent({ campaign: lost }));
    expect(text).toContain("Not confirmed as sent");
    expect(text).not.toContain("Open rate");
    expect(text).toContain("Bookings 9 bookings");
  });
});

describe("a sent campaign's SMS", () => {
  const NONE = { sent: 0, delivered: 0, failed: 0, unsubscribed: 0, cancelled: false };
  const sms = (c: Partial<Campaign>, results: Partial<typeof NONE> = {}) =>
    words(
      sent({
        campaign: campaign({
          status: "SENT",
          sentAt: NOW,
          recipientCount: 1204,
          resendBroadcastId: "b_1",
          textBody: "Boats are open this weekend.",
          textRecipientCount: 120,
          textDueAt: NOW,
          ...c,
        }),
        textResults: { ...NONE, ...results },
      })
    );

  it("isn't there for a campaign without one", () => {
    expect(words(sent())).not.toContain("SMS");
  });

  it("can be cancelled until everyone was tried", () => {
    const going = sms({}, { sent: 40, delivered: 38, failed: 1, unsubscribed: 2 });
    expect(going).toContain("SMS Cancel SMS Sending");
    expect(going).toContain("Recipients 120 Started Tue, Dec 22, 12:00 PM ET Sent 40 Delivered 38");
    expect(going).toContain("Failed 1 Unsubscribed 2");
    expect(going).toContain("KOS Yachts: Boats are open this weekend. Reply STOP to opt out.");
    const done = sms({ textFinishedAt: NOW }, { sent: 119, delivered: 110 });
    expect(done).toContain("SMS Sent Recipients 120");
    expect(done).not.toContain("Cancel SMS");
    expect(sms({ textFinishedAt: NOW }, { cancelled: true })).toContain("SMS Cancelled");
  });

  it("says when it starts, and follows the email's schedule when that's cancelled", () => {
    const textDueAt = new Date("2026-12-26T17:00:00Z");
    expect(sms({ textDueAt })).toContain(
      "SMS Cancel SMS Scheduled Recipients 120 Scheduled for Sat, Dec 26, 12:00 PM ET"
    );
    const scheduled = sms({
      status: "SCHEDULED",
      scheduledAt: new Date("2026-12-26T15:00:00Z"),
      textDueAt,
    });
    expect(scheduled).toContain("Cancel schedule");
    expect(scheduled).not.toContain("Cancel SMS");
  });

  it("says it wasn't sent when nobody could get it", () => {
    const text = sms({ textRecipientCount: 0, textDueAt: null });
    expect(text).toContain("SMS Not sent Recipients 0");
    expect(text).not.toContain("Cancel SMS");
  });
});

describe("the welcome email", () => {
  const welcome = (o: Partial<Parameters<typeof WelcomeScreen>[0]["welcome"]> = {}) =>
    renderToStaticMarkup(
      <WelcomeScreen
        welcome={{
          onAt: new Date("2026-12-20T17:00:00Z"),
          words: WELCOME_WORDS,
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
        myEmail="robin@example.com"
        myFirstName="Robin"
        readAt={NOW}
      />
    );

  it("has every word of the email to change, and a way back to the default", () => {
    const html = welcome();
    for (const label of [
      "Subject line",
      "Preview text",
      "Headline",
      "Body",
      "Image",
      "Button text",
    ]) {
      expect(words(html)).toContain(label);
    }
    expect(html).toContain('value="Welcome to KOS Yachts"');
    expect(html).toContain('placeholder="Book with HOLIDAY"');
    expect(words(html)).toContain("Send test email");
    // Nothing changed yet: nothing to save, and nothing to restore.
    expect(words(html)).not.toContain("Save changes");
    expect(words(html)).not.toContain("Restore default");
    const own = welcome({ words: { ...WELCOME_WORDS, subject: "Welcome aboard" }, offer: null });
    expect(own).toContain('value="Welcome aboard"');
    expect(own).toContain('placeholder="See the boats"');
    expect(words(own)).toContain("Restore default");
  });

  it("says it's on, what it brought in, and shows the code as people get it", () => {
    const html = welcome();
    expect(words(html)).toContain("On Since Sun, Dec 20");
    expect(words(html)).toContain("Emails sent 84 Bookings 5 With HOLIDAY");
    expect(words(html)).toContain("Turn off");
    expect(html).toContain("Book with HOLIDAY");
  });

  it("isn't going out without the address, even while it's on", () => {
    expect(words(welcome({ mailingAddress: null }))).toContain(
      "The welcome email isn't being sent. Add a mailing address."
    );
  });

  it("shows the email without a code that doesn't work, and says to change it", () => {
    const html = welcome({
      offerProblem: "HOLIDAY is deactivated. Select another offer, or remove it.",
    });
    expect(html).not.toContain("Book with HOLIDAY");
    expect(words(html)).toContain("Change offer");
    expect(words(html)).toContain("Offer Offer unavailable Promo code");
    expect(html).toMatch(/id="offer"[^>]*aria-invalid="true"/);
  });
});
