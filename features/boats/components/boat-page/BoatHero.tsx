"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ExternalLink, Plus, Ship } from "lucide-react";
import { ApprovalChip } from "@/features/availability/components/FreeBoats";
import { ownerApproval } from "@/features/availability/domain/free-boats";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import { SetOwnerSheet } from "@/features/owner-accounts/components/admin/SetOwnerSheet";
import type { OwnerAccountOption } from "@/features/owner-accounts/owner-accounts.types";
import { BackButton } from "@/shared/admin/components/BackButton";
import { GlassStat } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import type { OwnerApproval } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money";
import { BoatMenu } from "./BoatMenu";
import { BoatPhoto } from "./BoatPhoto";

export interface BoatHeroFacts {
  id: string;
  /** The name guests see. */
  title: string;
  /** Its own name, for the Set owner sheet. */
  name: string;
  photo: string | null;
  active: boolean;
  /** An owner's listing staff haven't put live yet. */
  awaitingSetup: boolean;
  instantBook: boolean;
  ownerApproval: OwnerApproval;
  ownerAccountId: string;
  ownerName: string;
  ownerIsHouse: boolean;
  /** Who runs the listing: KOS or the owner. */
  managedBy: "KOS" | "OWNER";
}

const chip = "inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset";
const money = (cents: number) => formatCents(cents, { showZeroCents: false });

/**
 * The boat page's header (PORTALS 9.8), over the boat's photo: its name with
 * Live and Ask or Pre-approved, the owner line (Change opens the Set owner
 * sheet), this year's booked and KOS keeps, and the actions: New trip on
 * this boat (gold), Public page and ⋯ (Hide, Delete).
 */
export function BoatHero({
  boat,
  paidBy,
  year,
  rates,
  owners,
}: {
  boat: BoatHeroFacts;
  /** How the owner is paid, in words (none for KOS fleet). */
  paidBy: ReactNode;
  year: { bookedCents: number; kosKeepsCents: number };
  rates: BoatRatesEditorVM;
  owners: OwnerAccountOption[];
}) {
  const [settingOwner, setSettingOwner] = useState(false);

  return (
    <section aria-labelledby="boat-title" className="glass-panel relative isolate mb-4 overflow-hidden p-0">
      <div aria-hidden className="absolute inset-y-0 right-0 -z-10 w-full md:w-[64%]">
        {boat.photo ? (
          <BoatPhoto url={boat.photo} context="hero" sizes="(min-width: 768px) 64vw, 100vw" className="absolute inset-0 size-full" />
        ) : (
          <div className="grid size-full place-items-center text-muted-foreground/30">
            <Ship className="size-20" />
          </div>
        )}
        <div className="absolute inset-0 bg-linear-to-r from-background via-background/55 to-transparent" />
        <div className="absolute inset-0 bg-linear-to-t from-background/80 via-transparent to-transparent" />
      </div>
      <div className="absolute inset-0 -z-20 bg-background" />

      <div className="flex flex-col gap-5 p-5 md:min-h-[300px] md:justify-between md:p-8">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <BackButton href="/admin/boats" />
            <h1 id="boat-title" className="min-w-0 text-3xl font-semibold leading-tight tracking-tight text-foreground md:text-[40px]">
              {boat.title}
            </h1>
            <span
              className={cn(
                chip,
                boat.active ? "bg-success-soft text-success ring-success/40" : "bg-glass-inset text-muted-foreground ring-glass-border"
              )}
            >
              {boat.active ? "Live" : boat.awaitingSetup ? "Owner listing" : "Hidden"}
            </span>
            <ApprovalChip approval={ownerApproval(boat)} />
            {boat.instantBook ? <span className={cn(chip, "bg-info-soft text-info ring-info/40")}>Instant Book</span> : null}
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[15px] text-foreground">
            <span className="text-muted-foreground">Owner</span>
            <Link href={`/admin/people/owners/${boat.ownerAccountId}`} className="font-semibold underline-offset-4 hover:underline">
              {boat.ownerName}
            </Link>
            <Button
              type="button"
              variant="glass"
              size="sm"
              className="h-7 rounded-full px-3 text-xs"
              aria-label="Change owner"
              onClick={() => setSettingOwner(true)}
            >
              Change
            </Button>
            {paidBy ? (
              <>
                <Dot />
                {paidBy}
              </>
            ) : null}
            <Dot />
            <span>Listing run by {boat.managedBy === "OWNER" ? "the owner" : "KOS"}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(2,220px)]">
            <Link
              href={`/admin/trips?boat=${boat.id}`}
              className="rounded-2xl outline-none transition-[filter] hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GlassStat size="lg" label="Booked this year" value={money(year.bookedCents)} className="h-full" />
            </Link>
            <GlassStat size="lg" label="KOS keeps this year" value={money(year.kosKeepsCents)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild className="h-11 gap-1.5 rounded-full px-5 font-semibold">
              <Link href={`/admin/trips/new?boatId=${boat.id}`}>
                <Plus className="size-4" />
                New trip on this boat
              </Link>
            </Button>
            <Button asChild variant="glass" className="h-11 gap-1.5 rounded-full px-5">
              <a href={`/boats/${boat.id}`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3.5" />
                Public page
              </a>
            </Button>
            <BoatMenu boatId={boat.id} name={boat.title} live={boat.active} />
          </div>
        </div>
      </div>

      <SetOwnerSheet
        open={settingOwner}
        onOpenChange={setSettingOwner}
        boat={{ id: boat.id, name: boat.name, ownerAccountId: boat.ownerAccountId, instantBook: boat.instantBook }}
        rates={rates}
        owners={owners}
      />
    </section>
  );
}

function Dot() {
  return (
    <span aria-hidden className="text-muted-foreground">
      ·
    </span>
  );
}
