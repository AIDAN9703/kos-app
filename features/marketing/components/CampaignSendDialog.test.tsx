import type { ComponentProps, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SendBlocker } from "./send-blockers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({}));

/** What the dialog hands its parts, to press a fix and close it as a browser would. */
const seen: {
  onFix?: (blocker: SendBlocker) => void;
  onCloseAutoFocus?: (e: { preventDefault: () => void }) => void;
} = {};

// The real one is drawn in a portal, which a string render leaves out.
vi.mock("@/shared/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Dialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
      open ? <div>{children}</div> : null,
    DialogContent: ({
      children,
      onCloseAutoFocus,
    }: Pick<typeof seen, "onCloseAutoFocus"> & { children?: ReactNode }) => {
      seen.onCloseAutoFocus = onCloseAutoFocus;
      return <div>{children}</div>;
    },
    DialogDescription: Part,
    DialogFooter: Part,
    DialogHeader: Part,
    DialogTitle: Part,
  };
});
vi.mock("./draft-parts", async (original) => {
  const parts = await original<typeof import("./draft-parts")>();
  return {
    ...parts,
    StopsNotice: (props: ComponentProps<typeof parts.StopsNotice>) => {
      seen.onFix = props.onFix;
      return <parts.StopsNotice {...props} />;
    },
  };
});

const { CampaignSendDialog } = await import("./CampaignSendDialog");
const { StopsNotice } = await import("./draft-parts");

const ENDED: SendBlocker = {
  kind: "field",
  section: "OFFER",
  field: "offer",
  what: "Offer unavailable",
  missing: false,
  message: "HOLIDAY is deactivated. Select another offer, or remove it.",
};
const NOW = new Date("2026-12-22T17:00:00Z");
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

const onOpenChange = vi.fn();
const onFix = vi.fn();
const dialog = (o: Partial<ComponentProps<typeof CampaignSendDialog>> = {}) =>
  renderToStaticMarkup(
    <CampaignSendDialog
      open
      onOpenChange={onOpenChange}
      audience="All subscribers"
      recipients={2}
      subject="Sail into the new year"
      offer={null}
      sms={null}
      goesAt={null}
      now={NOW}
      blockers={[]}
      pending={0}
      missing={0}
      onFix={onFix}
      onSend={async () => null}
      {...o}
    />
  );

describe("the review", () => {
  beforeEach(() => void vi.clearAllMocks());

  it("says what goes to whom, and what it goes without, apart from the recipients", () => {
    const text = words(dialog({ pending: 2 }));
    expect(text).toContain("Audience All subscribers 2 recipients");
    expect(text).toContain("Send to 2 recipients");
    expect(text).toContain(
      "Contacts not synced 2 recent changes aren't included in this send. Sync contacts"
    );
    expect(words(dialog())).not.toContain("Sync contacts");
  });

  it("says how many get the SMS, when it starts and about what it costs", () => {
    const sms = { text: "KOS Yachts: Boats are open.\nReply STOP to opt out.", recipients: 40 };
    expect(words(dialog())).not.toContain("SMS");
    // It's noon: the texts follow the email.
    expect(words(dialog({ sms }))).toContain(
      "SMS 40 recipients Starts after the email · About $0.52"
    );
    const goesAt = new Date("2026-12-23T14:00:00Z");
    expect(words(dialog({ sms, goesAt }))).toContain(
      "SMS 40 recipients Starts Wed, Dec 23, 12:00 PM ET · About $0.52"
    );
    expect(words(dialog({ sms: { ...sms, recipients: 0 } }))).toContain(
      "SMS Not sent No SMS subscribers in this audience"
    );
  });

  it("puts what stops it first, with its fix, and no way to send", () => {
    const html = dialog({ blockers: [ENDED], pending: 2 });
    expect(html).toContain('role="alert"');
    expect(words(html)).toMatch(
      /Needs attention HOLIDAY is deactivated\..* Change offer .*Audience/
    );
    expect(words(html)).not.toMatch(/Send to|Contacts not synced/);
  });

  it("closes for a fix, and only then goes to it, once", () => {
    dialog({ blockers: [ENDED] });
    seen.onFix?.(ENDED);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onFix).not.toHaveBeenCalled();
    const closed = { preventDefault: vi.fn() };
    seen.onCloseAutoFocus?.(closed);
    seen.onCloseAutoFocus?.(closed);
    expect(onFix.mock.calls).toEqual([[ENDED]]);
    expect(closed.preventDefault).toHaveBeenCalledOnce();
  });

  it("lets no fix be pressed while it's being sent", () => {
    const block = (disabled: boolean) =>
      renderToStaticMarkup(
        <StopsNotice inDialog disabled={disabled} stops={[ENDED]} pending={0} onFix={onFix} />
      );
    expect(block(true)).toMatch(/<fieldset disabled=""[^>]*>.*Change offer.*<\/fieldset>/);
    expect(block(false)).not.toContain("disabled=");
  });
});
