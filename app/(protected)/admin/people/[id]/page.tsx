import type { Metadata } from "next";
import { Fragment, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { sourceLabel } from "@/features/customers/components/customer-presentation";
import { ActivityTimeline } from "@/features/inquiries/components/ActivityTimeline";
import { BrokerCommission } from "@/features/people/components/BrokerCommission";
import { CaptainDetails, CrewNotes } from "@/features/people/components/CaptainDetails";
import { ContactButtons } from "@/features/people/components/ContactButtons";
import { dayWords } from "@/features/people/components/people-presentation";
import { PersonAccess } from "@/features/people/components/PersonAccess";
import { PersonConsent } from "@/features/people/components/PersonConsent";
import { PersonDetails } from "@/features/people/components/PersonDetails";
import { PersonLogin } from "@/features/people/components/PersonLogin";
import { PersonRoleChips, PersonTag } from "@/features/people/components/PersonRoleChips";
import { PersonTrips } from "@/features/people/components/PersonTrips";
import { AssignedToThem, NextThirtyDays } from "@/features/people/components/PersonWork";
import { getPersonPage } from "@/features/people/people.data";
import type { PersonPageVM } from "@/features/people/people.types";
import { UserActionsMenu } from "@/features/users/components/UserActionsMenu";
import { GlassColumns, GlassHero, GlassPage, RecordTitle } from "@/shared/admin/components/glass";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/components/ui/avatar";
import { Button } from "@/shared/components/ui/button";
import { AccessDenied } from "@/shared/lib/errors";

/** Their name · Admin: the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const result = await getPersonPage(id).catch(() => null);
  return { title: result && "page" in result ? `${result.page.name} · Admin` : "Person · Admin" };
}

/**
 * The facts under their name, each said once on the page: where a guest
 * came from (or when a broker record was added), and the owners they're in,
 * each opening its owner face.
 */
function headerFacts(person: PersonPageVM, now: Date): ReactNode[] {
  const facts: ReactNode[] = [];
  // A date stays on one line; the words around it may wrap on a phone.
  const day = (at: Date) => <span className="whitespace-nowrap">{dayWords(at, now)}</span>;
  if (person.customer) {
    facts.push(
      <>
        {sourceLabel(person.customer.source)}&nbsp;· {day(person.customer.createdAt)}
      </>
    );
  } else if (person.broker && !person.account) {
    facts.push(<>Added {day(person.broker.createdAt)}</>);
  }
  for (const o of person.owners) {
    facts.push(
      <>
        {o.role === "OWNER" ? "Owner of " : "Manages "}
        <Link
          href={`/admin/people/owners/${o.accountId}`}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          {o.accountName}
        </Link>
      </>
    );
  }
  return facts;
}

/**
 * One person (PORTALS 9.7, "The person page"): whichever of their ids the
 * link used, on their one page. A guest, a login, a broker with no login, or
 * all of these at once; each block shows only when it applies, and each fact
 * once. The wide column is what they do with KOS (their trips, their work as
 * crew or staff, their commission, the history); the side is who they are
 * (details, login, consent). With nothing in the first, or one short panel,
 * the details take it.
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
  // A guest's next step is a trip: the gold button, full width on a phone.
  const newTrip = isGuest && !person.deactivated;
  const facts = headerFacts(person, now);

  // What they do with KOS. Trips show for a guest, or anyone with trips or open leads.
  const showTrips =
    person.customer !== null &&
    (person.roles.includes("guest") || person.trips.length > 0 || person.leads.length > 0);
  const work = [
    showTrips ? (
      <PersonTrips
        key="trips"
        trips={person.trips}
        tripsTotal={person.tripsTotal}
        leads={person.leads}
        now={now}
        allHref={
          person.customer?.email
            ? `/admin/trips?search=${encodeURIComponent(person.customer.email)}`
            : null
        }
      />
    ) : !person.customer && person.roles.includes("guest") && person.account ? (
      <PersonTrips
        key="trips"
        trips={[]}
        tripsTotal={0}
        leads={[]}
        now={now}
        emptyText={
          person.account.emailVerified
            ? "No trips yet."
            : "No trips yet. Trips booked with this email show here once they verify it."
        }
      />
    ) : null,
    person.crewWork && person.crewWork.trips.length > 0 ? (
      <NextThirtyDays key="crew-work" work={person.crewWork} />
    ) : null,
    person.captain && person.account ? (
      <CaptainDetails
        key="captain"
        userId={person.account.id}
        captain={person.captain}
        canEdit={person.can.editLogin}
        now={now}
      />
    ) : null,
    person.crew?.notes ? <CrewNotes key="crew" notes={person.crew.notes} /> : null,
    person.assigned && person.account && person.assigned.rows.length > 0 ? (
      <AssignedToThem
        key="assigned"
        assigned={person.assigned}
        userId={person.account.id}
        now={now}
      />
    ) : null,
    person.broker ? (
      <BrokerCommission
        key="commission"
        personId={person.id}
        broker={person.broker}
        canEdit={person.can.editCommission}
      />
    ) : null,
    person.timeline.length > 0 ? (
      <ActivityTimeline key="activity" items={person.timeline} now={now} />
    ) : null,
  ].filter(Boolean);

  // One short panel (a broker's commission, crew notes) would sit alone beside the details and
  // login; then the details join it in the wide column, with the login beside them.
  const shortWork =
    work.length === 1 &&
    ["commission", "crew", "crew-work"].includes(String((work[0] as ReactElement).key));

  const details = <PersonDetails person={person} />;
  const about = (
    <>
      {person.account ? <PersonLogin person={person} account={person.account} /> : null}
      {person.customer ? <PersonConsent customer={person.customer} now={now} /> : null}
    </>
  );
  const hasAbout = person.account !== null || person.customer !== null;

  return (
    <GlassPage>
      <div className="flex flex-col gap-5">
        <GlassHero labelledBy="person-title">
          <div className="flex flex-col gap-5 p-5">
            <RecordTitle
              id="person-title"
              back="/admin/people"
              leading={
                // Not on a phone, where the name needs the room.
                <Avatar className="hidden size-14 shrink-0 ring-2 ring-glass-border sm:flex md:size-16">
                  {person.image ? <AvatarImage src={person.image} alt="" /> : null}
                  <AvatarFallback className="bg-glass-inset text-base font-semibold text-foreground/85 md:text-lg">
                    {person.initials}
                  </AvatarFallback>
                </Avatar>
              }
              above={
                // The access pencil is glued to the last chip, so on a phone it never sits on a line alone.
                <PersonRoleChips
                  roles={person.roles}
                  deactivated={person.deactivated}
                  trailing={
                    person.account && person.can.setRoles ? (
                      <PersonAccess
                        userId={person.account.id}
                        firstName={person.firstName}
                        roles={person.account.roles}
                      />
                    ) : null
                  }
                >
                  {person.hasLogin ? null : <PersonTag>No login</PersonTag>}
                </PersonRoleChips>
              }
              title={person.name}
              meta={
                facts.length > 0 ? (
                  <p>
                    {facts.map((fact, i) => (
                      <Fragment key={i}>
                        {/* A no-break space before the dot: a wrapped line never starts with "·". */}
                        {i > 0 ? "\u00a0· " : null}
                        {fact}
                      </Fragment>
                    ))}
                  </p>
                ) : null
              }
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <ContactButtons email={person.email} phone={person.phone} />
              <div
                className={
                  newTrip
                    ? "flex w-full items-center gap-2 sm:ml-auto sm:w-auto"
                    : "ml-auto flex items-center gap-2"
                }
              >
                {newTrip ? (
                  <Button asChild size="pill" className="h-11 min-w-0 flex-1 sm:flex-none">
                    <Link href={`/admin/trips/new?customerId=${person.customer!.id}`}>
                      <Plus />
                      <span className="truncate">New trip for {person.firstName}</span>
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
              </div>
            </div>
          </div>
          {person.deactivated && person.account ? (
            <p className="border-t border-glass-border px-5 py-3.5 text-sm text-muted-foreground">
              They can&apos;t sign in. Reactivate them from the ⋯ menu.
            </p>
          ) : null}
        </GlassHero>

        {work.length > 0 && !shortWork ? (
          <GlassColumns
            split="7/5"
            side={
              <>
                {details}
                {about}
              </>
            }
            sideLabel="About them"
          >
            {work}
          </GlassColumns>
        ) : (
          <GlassColumns split="7/5" side={hasAbout ? about : null} sideLabel="Their login">
            {work}
            {details}
          </GlassColumns>
        )}
      </div>
    </GlassPage>
  );
}
