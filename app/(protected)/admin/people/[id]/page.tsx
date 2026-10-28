import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { ActivityTimeline } from "@/features/inquiries/components/ActivityTimeline";
import { BrokerCommission } from "@/features/people/components/BrokerCommission";
import { ContactBand } from "@/features/people/components/ContactBand";
import { PersonConsent } from "@/features/people/components/PersonConsent";
import { PersonDetails } from "@/features/people/components/PersonDetails";
import { PersonLogin } from "@/features/people/components/PersonLogin";
import { PersonOwners } from "@/features/people/components/PersonOwners";
import { PersonRoleChips, PersonTag } from "@/features/people/components/PersonRoleChips";
import { PersonTrips } from "@/features/people/components/PersonTrips";
import { PersonWork } from "@/features/people/components/PersonWork";
import { getPersonPage } from "@/features/people/people.data";
import { UserActionsMenu } from "@/features/users/components/UserActionsMenu";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/components/ui/avatar";
import { Button } from "@/shared/components/ui/button";
import { AccessDenied } from "@/shared/lib/errors";

/**
 * One person (PORTALS 9.7, "The person page"): whichever of their ids the
 * link used, on their one page. A guest, a login, a broker with no login, or
 * all of these at once; each block shows only when it applies.
 */
export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const result = await getPersonPage(id).catch((error: unknown) => {
    if (error instanceof AccessDenied && error.status === 404) notFound();
    throw error;
  });
  if ("redirect" in result) redirect(result.redirect);
  const person = result.page;
  const now = new Date();
  const promote = query.promote === "captain" || query.promote === "crew" ? query.promote : null;
  const isGuest = person.roles.includes("guest") && person.customer !== null;

  return (
    <GlassPage>
      <GlassHeader
        back="/admin/people"
        leading={
          // Smaller on a phone, so the name and contact pills keep their room.
          <Avatar className="size-12 shrink-0 ring-2 ring-glass-border sm:size-16">
            {person.image ? <AvatarImage src={person.image} alt="" /> : null}
            <AvatarFallback className="bg-glass-inset text-base font-semibold text-foreground/85 sm:text-lg">
              {person.initials}
            </AvatarFallback>
          </Avatar>
        }
        title={person.name}
        meta={
          <div className="flex flex-col gap-2.5">
            <PersonRoleChips roles={person.roles} deactivated={person.deactivated} />
            <ContactBand email={person.email} phone={person.phone}>
              <PersonTag>{person.hasLogin ? "Has a login" : "No login"}</PersonTag>
            </ContactBand>
          </div>
        }
        actions={
          <>
            {isGuest && !person.deactivated ? (
              <Button asChild className="h-11 gap-1.5 rounded-full px-5 font-semibold">
                <Link href={`/admin/trips/new?customerId=${person.customer!.id}`}>
                  <Plus className="size-4" />
                  New trip for {person.firstName}
                </Link>
              </Button>
            ) : null}
            {person.account ? (
              <UserActionsMenu
                userId={person.account.id}
                name={person.name}
                hasPassword={person.account.signInMethods.includes("credential")}
                deactivated={person.account.deactivated}
                canDelete={person.account.canDelete}
                isSelf={person.can.isSelf}
                captainStatus={person.account.captainStatus}
                crewStatus={person.account.crewStatus}
                openPromote={promote}
              />
            ) : null}
          </>
        }
      />

      {person.deactivated && person.account ? (
        <p className="glass-panel mb-4 px-5 py-3 text-sm text-destructive">
          Deactivated: they can&apos;t sign in. Reactivate them from the ⋯ menu.
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <PersonDetails person={person} />
          {person.account ? <PersonLogin person={person} account={person.account} /> : null}
          {person.customer ? <PersonConsent customer={person.customer} /> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {person.customer ? (
            <PersonTrips
              trips={person.trips}
              tripsTotal={person.tripsTotal}
              leads={person.leads}
              now={now}
            />
          ) : person.roles.includes("guest") && person.account ? (
            <GlassPanel title="Trips">
              <p className="text-sm text-muted-foreground">
                {person.account.emailVerified
                  ? "No trips yet."
                  : "No trips yet. Trips booked with this email show here once they verify it."}
              </p>
            </GlassPanel>
          ) : null}
          <PersonWork person={person} now={now} />
          {person.broker ? (
            <BrokerCommission
              personId={person.id}
              broker={person.broker}
              canEdit={person.can.editCommission}
            />
          ) : null}
          {person.owners.length > 0 ? <PersonOwners owners={person.owners} /> : null}
          {person.customer || person.broker || person.timeline.length > 0 ? (
            <ActivityTimeline
              items={person.timeline}
              now={now}
              emptyText="Changes to them will show here."
            />
          ) : null}
        </div>
      </div>
    </GlassPage>
  );
}
