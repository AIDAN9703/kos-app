import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptionResult } from "@/features/marketing/studio.types";
import type { Button as RealButton } from "@/shared/components/ui/button";

const toast = vi.fn();
vi.mock("@/shared/lib/hooks/use-toast", () => ({ toast, useToast: () => ({ toast }) }));
// The first button drawn is Generate.
const buttons: ComponentProps<typeof RealButton>[] = [];
vi.mock("@/shared/components/ui/button", () => ({
  Button: (props: ComponentProps<typeof RealButton>) => {
    buttons.push(props);
    return null;
  },
}));
// flushSync and the focus need a page; the string render has none.
vi.mock("react-dom", async (original) => ({
  ...(await original<object>()),
  flushSync: (change: () => void) => change(),
}));

const { GenerateCaption } = await import("./GenerateCaption");

type Props = ComponentProps<typeof GenerateCaption>;
const onCaption = vi.fn();
const onRefused = vi.fn();
const onWriting = vi.fn();

function press(props: Partial<Props> = {}) {
  buttons.length = 0;
  renderToStaticMarkup(
    <GenerateCaption
      input={{ channels: ["INSTAGRAM"] }}
      hasCaption={false}
      onCaption={onCaption}
      onRefused={onRefused}
      onWriting={onWriting}
      {...props}
    />
  );
  buttons[0].onClick?.({} as never);
}
/** The route's answer, and whether the form was waiting when it was asked for. */
const answer = (body: CaptionResult) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      expect(onWriting.mock.calls).toEqual([[true]]);
      return new Response(JSON.stringify(body));
    })
  );
const answered = () => vi.waitFor(() => expect(onWriting).toHaveBeenLastCalledWith(false));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("document", { activeElement: null, body: {} });
});
afterEach(() => vi.unstubAllGlobals());

describe("Generate, beside a caption", () => {
  it("fills an empty field, with what to check in it, and has its form wait meanwhile", async () => {
    answer({ ok: true, caption: "The light turns at 5:40.", warnings: ["Check the price."] });
    press();
    await vi.waitFor(() =>
      expect(onCaption).toHaveBeenCalledWith("The light turns at 5:40.", ["Check the price."])
    );
    expect(onWriting.mock.calls).toEqual([[true], [false]]);
  });

  it("leaves a written one alone", async () => {
    answer({ ok: true, caption: "The light turns at 5:40.", warnings: [] });
    press({ hasCaption: true });
    await answered();
    expect(onCaption).not.toHaveBeenCalled();
  });

  it("names the field it still needs, without asking", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    press({ input: { channels: [] } });
    expect(onRefused).toHaveBeenCalledWith({ channels: ["Select at least one channel."] });
    expect(fetch).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("puts a refusal under its field, and any other in a message", async () => {
    const fieldErrors = { campaignId: ["Select another campaign."] };
    answer({ ok: false, message: "Please check the highlighted fields.", fieldErrors });
    press();
    await answered();
    expect(onRefused).toHaveBeenCalledWith(fieldErrors);
    expect(toast).not.toHaveBeenCalled();

    vi.clearAllMocks();
    answer({ ok: false, message: "Idea Studio is busy." });
    press();
    await answered();
    expect(onRefused).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Caption not generated",
        description: "Idea Studio is busy.",
      })
    );
  });
});
