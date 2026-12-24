import { useCallback, useEffect, useRef, useState } from "react";
import { saveCampaignDraft } from "@/features/marketing/marketing.actions";
import type { CampaignFields, EmailWords } from "@/features/marketing/marketing.types";
import { toast } from "@/shared/lib/hooks/use-toast";
import { Autosave, SAVED, saveAnswerOf, type AutosaveState } from "./autosave";

/** A draft, or the welcome email's words, as the actions take them: an empty image, button or link is "". */
export function draftInput<F extends EmailWords>(f: F) {
  return {
    ...f,
    imageUrl: f.imageUrl ?? "",
    buttonLabel: f.buttonLabel ?? "",
    buttonUrl: f.buttonUrl ?? "",
  };
}

/**
 * A draft campaign's fields, saved as they change (autosave.ts). It also
 * saves when the tab is hidden or the page is closing (the browser asks
 * "Leave site?" while a save is due), and once more when the editor closes
 * inside the app (the back arrow, the rail); if that last save fails, a
 * toast says so, since the page is gone. One editor per campaign: the page
 * keys it by the campaign's id.
 */
export function useCampaignAutosave(campaignId: string, initial: () => CampaignFields) {
  const [fields, setFields] = useState(initial);
  const latest = useRef(fields);
  const [state, setState] = useState<AutosaveState>(SAVED);
  const [autosave] = useState(
    () =>
      new Autosave<CampaignFields>(
        fields,
        async (f) => saveAnswerOf(await saveCampaignDraft(campaignId, draftInput(f))),
        setState
      )
  );

  useEffect(() => {
    autosave.open();
    const flush = () => {
      if (autosave.busy) void autosave.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!autosave.busy) return;
      void autosave.flush();
      // Asks "Leave site?", so the save has time to land.
      e.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
      void autosave.leave().then((saved) => {
        if (!saved) {
          toast({
            title: "Latest changes not saved",
            description: "Open the campaign again to check it.",
            variant: "destructive",
          });
        }
      });
    };
  }, [autosave]);

  const set = useCallback(
    <K extends keyof CampaignFields>(key: K, value: CampaignFields[K]) => {
      const next = { ...latest.current, [key]: value };
      latest.current = next;
      setFields(next);
      autosave.change(next);
    },
    [autosave]
  );

  const flush = useCallback(() => autosave.flush(), [autosave]);
  const discard = useCallback(() => autosave.discard(), [autosave]);
  /** The save state right now, which `state` shows only after the next render (after a flush, say). */
  const current = useCallback(() => autosave.state, [autosave]);

  return { fields, set, state, flush, discard, current };
}
