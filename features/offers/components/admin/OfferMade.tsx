"use client";

import { useEffect } from "react";
import { Notice } from "@/shared/components/blocks/notice";
import type { OfferOpenTo } from "@/shared/domain/values";
import { LINK_WORDS } from "./offer-words";

/**
 * The good news on a new offer's page, once: the address loses its ?made=1, so a refresh or a
 * saved link opens the page without it.
 */
export function OfferMade({ title, openTo }: { title: string; openTo: OfferOpenTo }) {
  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  return (
    <Notice tone="success" title={title} role="status" className="mb-5">
      <p className="text-meta">{LINK_WORDS[openTo]}</p>
    </Notice>
  );
}
