"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import { SetOwnerSheet } from "@/features/owner-accounts/components/admin/SetOwnerSheet";
import type { OwnerAccountOption } from "@/features/owner-accounts/owner-accounts.types";
import { newTripHref } from "@/features/trips/components/composer/composer-href";
import {
  GLASS_HERO_SIZES,
  GlassHero,
  GlassStat,
  RecordTitle,
} from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { formatCents } from "@/shared/money";
import { BoatChip, BoatStatusChip } from "../BoatChips";
import { BoatMenu } from "./BoatMenu";
import { BoatPhoto } from "./BoatPhoto";

interface BoatHeroFacts {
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
  ownerAccountId: string;
  ownerName: string;
  ownerIsHouse: boolean;
  /** Who runs the listing: KOS or the owner. */
  managedBy: "KOS" | "OWNER";
}

/** Headline figures in whole dollars ("$893", not "$892.67"). */
const dollars = (cents: number) =>
  formatCents(Math.round(cents / 100) * 100, { showZeroCents: false });

/**
 * The boat page's header (PORTALS 9.8), a GlassHero with the boat's photo
 * fading in on the right. RecordTitle: Live (or Hidden) and Instant book
 * over the name; the owner line under it (the pencil opens the Set owner
 * sheet). Then this year's booked and KOS keeps, each only once there's
 * money in it (KOS keeps only for a viewer who sees the economics: the door
 * sends null otherwise), and the actions: New trip on this boat (gold),
 * Public page while it's live (in ⋯ on a phone) and ⋯ (Hide, Delete). The
 * pencil shows only when the viewer may change the owner (`setsOwner`).
 */
export function BoatHero({
  boat,
  paidBy,
  year,
  rates,
  owners,
  canMoveBoats,
  setsOwner,
}: {
  boat: BoatHeroFacts;
  /** How the owner is paid, in words (none for KOS fleet). */
  paidBy: ReactNode;
  year: { bookedCents: number; kosKeepsCents: number | null };
  rates: BoatRatesEditorVM;
  owners: OwnerAccountOption[];
  /** owner:move-boats: the Set owner sheet offers a correction too. */
  canMoveBoats: boolean;
  /**
   * The pencil: anyone with owner:move-boats, and anyone else while a sale
   * would move no owner pay (the door would refuse it otherwise).
   */
  setsOwner: boolean;
}) {
  const [settingOwner, setSettingOwner] = useState(false);
  // A hidden boat's public page is a 404, so it's only offered while the boat is live.
  const publicHref = boat.active ? `/boats/${boat.id}` : null;
  const figures = [
    { label: "Booked this year", cents: year.bookedCents, href: `/admin/trips?boat=${boat.id}` },
    ...(year.kosKeepsCents === null
      ? []
      : [{ label: "KOS keeps this year", cents: year.kosKeepsCents, href: null }]),
  ].filter((f) => Math.round(f.cents / 100) !== 0);

  return (
    <GlassHero
      labelledBy="boat-title"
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
      {/* With a photo beside the words, a little height so the hull has room to show. */}
      <div
        className={
          boat.photo
            ? "flex flex-col justify-between gap-6 p-5 @3xl/hero:min-h-64"
            : "flex flex-col gap-6 p-5"
        }
      >
        <RecordTitle
          id="boat-title"
          back="/admin/boats"
          above={
            <>
              <BoatStatusChip active={boat.active} awaitingSetup={boat.awaitingSetup} />
              {boat.instantBook ? <BoatChip tone="info">Instant book</BoatChip> : null}
            </>
          }
          title={boat.title}
          meta={
            // One line from sm up; a line each on a phone, so no dot is left at a line's end.
            <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
              <span className="flex items-center gap-2">
                <span className="text-muted-foreground">Owner</span>
                <Link
                  href={`/admin/people/owners/${boat.ownerAccountId}`}
                  className="font-semibold underline-offset-4 hover:underline"
                >
                  {boat.ownerName}
                </Link>
                {setsOwner ? (
                  <button
                    type="button"
                    aria-label="Change owner"
                    onClick={() => setSettingOwner(true)}
                    className="-my-1 grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                ) : null}
              </span>
              {paidBy ? (
                <span className="flex items-center gap-2">
                  <Dot />
                  {paidBy}
                </span>
              ) : null}
              {/* KOS runs every fleet listing; who runs it only needs saying for an owner's boat. */}
              {boat.ownerIsHouse ? null : (
                <span className="flex items-center gap-2">
                  <Dot />
                  Listing run by {boat.managedBy === "OWNER" ? "the owner" : "KOS"}
                </span>
              )}
            </div>
          }
        />

        <div className="flex flex-wrap items-end justify-between gap-4">
          {figures.length > 0 ? (
            <div className="grid w-full grid-cols-2 gap-2.5 sm:w-auto sm:grid-cols-[repeat(2,200px)]">
              {figures.map((f) =>
                f.href ? (
                  <Link
                    key={f.label}
                    href={f.href}
                    className="group rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <GlassStat
                      label={f.label}
                      value={dollars(f.cents)}
                      className="h-full transition-colors group-hover:bg-glass-hover"
                    />
                  </Link>
                ) : (
                  <GlassStat key={f.label} label={f.label} value={dollars(f.cents)} />
                )
              )}
            </div>
          ) : null}
          <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button asChild size="pill" className="h-11 flex-1 sm:flex-none">
              <Link href={newTripHref({ boatId: boat.id })}>
                <Plus />
                New trip on this boat
              </Link>
            </Button>
            {publicHref ? (
              <Button asChild variant="glass" size="pill" className="h-11 max-sm:hidden">
                <a href={publicHref} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  Public page
                </a>
              </Button>
            ) : null}
            <BoatMenu
              boatId={boat.id}
              name={boat.title}
              live={boat.active}
              publicHref={publicHref}
            />
          </div>
        </div>
      </div>

      {setsOwner ? (
        <SetOwnerSheet
          open={settingOwner}
          onOpenChange={setSettingOwner}
          boat={{
            id: boat.id,
            name: boat.name,
            ownerAccountId: boat.ownerAccountId,
          }}
          rates={rates}
          owners={owners}
          canMoveBoats={canMoveBoats}
        />
      ) : null}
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
