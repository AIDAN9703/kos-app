import type { ReactNode } from "react";
import { notFound } from "next/navigation";

import { getPublicBoat } from "@/features/boats/boat.data";
import { BookingNavbar } from "@/features/trips/components/book/BookingNavbar";

export const dynamic = "force-dynamic";

/** The booking pages of one listed boat, under the slim booking header. */
export default async function BookingLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ boatId: string }>;
}) {
  const { boatId } = await params;
  if (!(await getPublicBoat(boatId))) notFound();
  return (
    <>
      <BookingNavbar />
      {children}
    </>
  );
}
