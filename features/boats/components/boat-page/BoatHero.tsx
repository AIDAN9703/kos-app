"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { ApprovalChip } from "@/features/availability/components/FreeBoats";
import { ownerApproval } from "@/features/availability/domain/free-boats";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import { SetOwnerSheet } from "@/features/owner-accounts/components/admin/SetOwnerSheet";
import type { OwnerAccountOption } from "@/features/owner-accounts/owner-accounts.types";
import { BackButton } from "@/shared/admin/components/BackButton";
import { GLASS_HERO_SIZES, GlassHero, GlassStat } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import type { OwnerApproval } from "@/shared/domain/values";
import { formatCents } from "@/shared/money";
import { BoatChip, BoatStatusChip } from "../BoatChips";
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

const money = (cents: number) => formatCents(cents, { showZeroCents: false });

/**
 * The boat page's header (PORTALS 9.8), a GlassHero with the boat's photo
 * fading in on the right: its name with Live and Ask or Pre-approved, the
 * owner line (the pencil opens the Set owner sheet), this year's booked and
 * KOS keeps, and the actions: New trip on this boat (gold), Public page and
 * ⋯ (Hide, Delete).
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
    <GlassHero
      labelledBy="boat-title"
      className="mb-4"
      photo={
        boat.photo ? (
          <BoatPhoto
            url={boat.photo}
            context="hero"
            sizes={GLASS_HERO_SIZES}
            className="absolute inset-0 size-full"
          />
        ) : null
      }
    >
      <div className="flex flex-col gap-5 p-5 @4xl/hero:min-h-[300px] @4xl/hero:justify-between md:p-8">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <BackButton href="/admin/boats" />
            <h1
              id="boat-title"
              className="min-w-0 text-3xl font-semibold leading-tight tracking-tight text-foreground md:text-[40px]"
            >
              {boat.title}
            </h1>
            <BoatStatusChip active={boat.active} awaitingSetup={boat.awaitingSetup} />
            {/* A KOS fleet boat is never asked; the owner line already says it's the fleet's. */}
            {boat.ownerIsHouse ? null : <ApprovalChip approval={ownerApproval(boat)} />}
            {boat.instantBook ? <BoatChip tone="info">Instant Book</BoatChip> : null}
          </div>
          {/* One line from sm up; a line each on a phone, so no dot is left at a line's end. */}
          <div className="flex flex-col gap-1 text-[15px] text-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
            <span className="flex items-center gap-2">
              <span className="text-muted-foreground">Owner</span>
              <Link
                href={`/admin/people/owners/${boat.ownerAccountId}`}
                className="font-semibold underline-offset-4 hover:underline"
              >
                {boat.ownerName}
              </Link>
              <button
                type="button"
                aria-label="Change owner"
                onClick={() => setSettingOwner(true)}
                className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
              >
                <Pencil className="size-3.5" />
              </button>
            </span>
            {paidBy ? (
              <span className="flex items-center gap-2">
                <Dot />
                {paidBy}
              </span>
            ) : null}
            <span className="flex items-center gap-2">
              <Dot />
              Listing run by {boat.managedBy === "OWNER" ? "the owner" : "KOS"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid w-full grid-cols-2 gap-2.5 sm:w-auto sm:grid-cols-[repeat(2,220px)]">
            <Link
              href={`/admin/trips?boat=${boat.id}`}
              className="rounded-2xl outline-none transition-[filter] hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GlassStat
                size="lg"
                label="Booked this year"
                value={money(year.bookedCents)}
                className="h-full"
              />
            </Link>
            <GlassStat size="lg" label="KOS keeps this year" value={money(year.kosKeepsCents)} />
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              asChild
              className="h-11 flex-1 gap-1.5 rounded-full px-5 font-semibold sm:flex-none"
            >
              <Link href={`/admin/trips/new?boatId=${boat.id}`}>
                <Plus className="size-4" />
                New trip on this boat
              </Link>
            </Button>
            <Button asChild variant="glass" className="h-11 gap-1.5 rounded-full border-0 px-5">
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
        boat={{
          id: boat.id,
          name: boat.name,
          ownerAccountId: boat.ownerAccountId,
          instantBook: boat.instantBook,
        }}
        rates={rates}
        owners={owners}
      />
    </GlassHero>
  );
}

function Dot() {
  return (
    <span aria-hidden className="hidden text-muted-foreground sm:inline">
      ·
    </span>
  );
}
