import type { Metadata } from "next";
import type { ReactNode } from "react";
import { OwnerGlassFrame } from "@/features/owner-dashboard/components/OwnerGlassFrame";

export const metadata: Metadata = {
  title: "Owner invite",
  robots: { index: false, follow: false },
};

/** Where an owner invite lands (PORTALS 4.4): the same flow, in the portal's glass theme. */
export default function OwnerInviteLayout({ children }: { children: ReactNode }) {
  return <OwnerGlassFrame>{children}</OwnerGlassFrame>;
}
