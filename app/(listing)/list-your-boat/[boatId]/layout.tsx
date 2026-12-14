import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { FlowShell } from "@/features/owner-listing/components/flow/FlowShell";
import { flowStateFrom } from "@/features/owner-listing/components/flow/flow-state";
import { getMyListing } from "@/features/owner-listing/listing.data";
import { requireAuth } from "@/shared/lib/utils/auth-utils";

/**
 * The frame around every step of one listing. It sits above the steps, so
 * the voyage scene and the preview card stay put while the owner moves
 * between them; each step's page hands in the saved listing as it loads.
 */
export default async function ListingStepsLayout({
  params,
  children,
}: {
  params: Promise<{ boatId: string }>;
  children: ReactNode;
}) {
  const [, { boatId }] = await Promise.all([requireAuth(), params]);
  const draft = await getMyListing(boatId);
  if (!draft) notFound();
  return <FlowShell initial={flowStateFrom(draft)}>{children}</FlowShell>;
}
