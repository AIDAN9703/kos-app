import type { Metadata } from "next";
import type { ReactNode } from "react";
import { OwnerGlassFrame } from "@/features/owner-dashboard/components/OwnerGlassFrame";

export const metadata: Metadata = {
  title: "Your charter",
  robots: { index: false, follow: false },
};

/** The answer link (/o/[token], PORTALS 9.11): no login, no tabs. Mobile first. */
export default function AnswerLinkLayout({ children }: { children: ReactNode }) {
  return <OwnerGlassFrame>{children}</OwnerGlassFrame>;
}
