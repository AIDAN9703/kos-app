import type { Metadata } from "next";
import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Plus } from "lucide-react";
import {
  BrokerClientsList,
  PersonBrokerPanel,
} from "@/features/commissions/components/PersonBrokerPanel";
import { ActivityStory, PanelScroll } from "@/features/inquiries/components/ActivityTimeline";
import { CaptainDetails, CrewNotes } from "@/features/people/components/CaptainDetails";
import { dayWords, joinedAt } from "@/features/people/components/people-presentation";
import { PersonConsent } from "@/features/people/components/PersonConsent";
import { PersonDetails } from "@/features/people/components/PersonDetails";
import { PersonLogin } from "@/features/people/components/PersonLogin";
import { PersonRoleChips } from "@/features/people/components/PersonRoleChips";
import { PersonStory, type PersonStoryTab } from "@/features/people/components/PersonStory";
import { RecordActionsMenu } from "@/features/people/components/RecordActionsMenu";
import {
  NextThirtyDaysList,
  PanelCount,
  PersonTripsList,
  TripRows,
} from "@/features/people/components/PersonTrips";
import { getPersonPage } from "@/features/people/people.data";
import type { PersonPageVM } from "@/features/people/people.types";
import { newTripHref } from "@/features/trips/components/composer/composer-href";
import { ContactLine } from "@/features/trips/components/shared/ContactLine";
import { UserActionsMenu } from "@/features/users/components/UserActionsMenu";
import { GlassColumns, GlassHero, GlassPage, RecordTitle } from "@/shared/admin/components/glass";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/components/ui/avatar";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { AccessDenied } from "@/shared/lib/errors";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { mailableEmail } from "@/shared/lib/utils/people-display";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { mayOpenPage, requirePage } from "@/shared/lib/utils/auth-utils";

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
 * The facts under their name, each said once on the page: when they joined
 * (the earliest of their guest record, login and broker record; "Added" for
 * someone with no login, who never signed up), and the owners they're in,
 * each opening its owner face.
 */
function headerFacts(person: PersonPageVM, now: Date): ReactNode[] {
  const facts: ReactNode[] = [];
  const joined = joinedAt(person);
  if (joined) {
    // A date stays on one line; the words around it may wrap on a phone.
    facts.push(
      <>
        {person.account ? "Joined" : "Added"}{" "}
        <span className="whitespace-nowrap">{dayWords(joined, now)}</span>
      </>
    );
  }
  for (const o of person.owners) {
    facts.push(
      <>
        {o.role === "OWNER" ? "Owner of " : "Manages "}
        <Link
          href={`/admin/directory/owners/${o.accountId}`}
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
 * The right column's tabs, each only when it applies: their Activity
 * (always, one muted line when empty), their Trips as the guest (open leads,
 * trips, then closed leads), a captain's or crew's Next 30 days, the trips
 * assigned to staff, and a broker's clients. Lists scroll inside the panel,
 * as the story does.
 */
function storyTabs(person: PersonPageVM, now: Date): PersonStoryTab[] {
  const tabs: PersonStoryTab[] = [
    {
      value: "activity",
      label: "Activity",
      content: (
        <ActivityStory
          items={person.timeline}
          now={now}
          emptyText="Messages, notes and changes to their record will show here."
        />
      ),
    },
  ];

  // Trips show for a guest, or anyone with trips or open leads; a guest with a login and no
  // guest record yet gets the empty list, saying when their trips will show.
  const listed = person.trips.length + person.leads.length;
  const total = person.tripsTotal + person.leads.length;
  if (
    person.customer !== null &&
    (person.roles.includes("guest") || person.trips.length > 0 || person.leads.length > 0)
  ) {
    tabs.push({
      value: "trips",
      label: "Trips",
      count: total,
      aside: (
        <PanelCount
          shown={listed}
          total={total}
          href={
            person.customer.email
              ? `/admin/trips?search=${encodeURIComponent(person.customer.email)}`
              : null
          }
        />
      ),
      content: (
        <PanelScroll>
          <PersonTripsList trips={person.trips} leads={person.leads} now={now} />
        </PanelScroll>
      ),
    });
  } else if (!person.customer && person.roles.includes("guest") && person.account) {
    tabs.push({
      value: "trips",
      label: "Trips",
      count: 0,
      content: (
        <PersonTripsList
          trips={[]}
          leads={[]}
          now={now}
          emptyText={
            person.account.emailVerified
              ? "No trips yet."
              : "No trips yet. Trips booked with this email show here once they verify it."
          }
        />
      ),
    });
  }

  if (person.crewWork && person.crewWork.trips.length > 0) {
    tabs.push({
      value: "next",
      label: "Next 30 days",
      count: person.crewWork.trips.length,
      content: (
        <PanelScroll>
          <NextThirtyDaysList work={person.crewWork} />
        </PanelScroll>
      ),
    });
  }

  if (person.assigned && person.account && person.assigned.rows.length > 0) {
    tabs.push({
      value: "assigned",
      label: "Assigned",
      count: person.assigned.total,
      aside: (
        <PanelCount
          shown={person.assigned.rows.length}
          total={person.assigned.total}
          href={`/admin/trips?staff=${person.account.id}`}
        />
      ),
      content: (
        <PanelScroll>
          <TripRows trips={person.assigned.rows} now={now} showGuest />
        </PanelScroll>
      ),
    });
  }

  // A broker's clients (a team record has none to list); the Broker panel says how many.
  const panel = person.brokerPanel;
  if (panel && panel.show !== "team" && panel.clientCount > 0) {
    tabs.push({
      value: "clients",
      label: "Clients",
      count: panel.clientCount,
      aside: <PanelCount shown={panel.clients.length} total={panel.clientCount} />,
      content: (
        <PanelScroll>
          <BrokerClientsList clients={panel.clients} now={now} />
        </PanelScroll>
      ),
    });
  }
  return tabs;
}

/**
 * One person (PORTALS 9.7, "The person page"): whichever of their ids the
 * link used, on their one page. A guest, a login, a broker with no login, or
 * all of these at once; each block shows only when it applies, and each fact
 * once. The header says who they are (their roles, display only, beside the
 * name; when they joined; their email and phone to copy). The wide column is
 * about them (details, login details, a broker's rate, Zelle and what
 * they're owed, consent, a captain's or crew's notes); the side is what
 * they've done with KOS, in one panel (Activity, and pills for their trips,
 * work and clients), first on a phone and in view while the page scrolls.
 */
export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requirePage(...ADMIN_PAGE_ACCESS.person);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const result = await getPersonPage(id).catch((error: unknown) => {
    if (error instanceof AccessDenied && error.status === 404) notFound();
    throw error;
  });
  if ("redirect" in result) redirect(result.redirect);
  const person = result.page;
  const now = new Date();
  const promote = query.promote === "captain" || query.promote === "crew" ? query.promote : null;
  // Someone only on the mailing list becomes a guest with their first trip.
  const isGuest = (person.roles.includes("guest") || person.listOnly) && person.customer !== null;
  // A guest's next step is a trip: the gold button, full width on a phone (for a role that
  // starts trips: the composer's door is trip:create).
  const newTrip = isGuest && !person.deactivated && mayOpenPage(user, ADMIN_PAGE_ACCESS.newTrip);
  const facts = headerFacts(person, now);
  const phone = formatPhoneNumberForDisplay(person.phone) || null;
  // Someone with no login has the record's own ⋯ (a guest's Delete, a broker's Deactivate and Delete).
  const recordMenu =
    !person.account &&
    (person.can.delete || person.can.deactivateRecord || person.can.deleteBlockedBy !== null);

  const tabs = storyTabs(person, now);
  // Activity first, unless it's empty and another tab has rows.
  const initial =
    person.timeline.length > 0
      ? "activity"
      : (tabs.find((t) => t.value !== "activity" && (t.count ?? 0) > 0)?.value ?? "activity");
  // On a phone the story comes before the details, but not when it would open on an empty line.
  const storyFirst =
    person.timeline.length > 0 || tabs.some((t) => t.value !== "activity" && (t.count ?? 0) > 0);

  return (
    <GlassPage>
      <div className="flex flex-col gap-5">
        <GlassHero labelledBy="person-title">
          <div className="flex flex-col gap-5 p-5">
            <RecordTitle
              id="person-title"
              back="/admin/directory"
              leading={
                // Not on a phone, where the name needs the room.
                <Avatar size="xl" className="hidden sm:flex">
                  {person.image ? <AvatarImage src={person.image} alt="" /> : null}
                  <AvatarFallback>{person.initials}</AvatarFallback>
                </Avatar>
              }
              title={person.name}
              // Display only: admin and broker access is Login details' Access row, captain and
              // crew the ⋯ menu, an owner's team the owner page.
              titleAside={
                <PersonRoleChips roles={person.roles} deactivated={person.deactivated}>
                  {/* As on the list: only a broker record nobody signs in with. */}
                  {person.kind === "broker" ? <Badge>No login</Badge> : null}
                  {/* Not a guest yet: the Directory's list leaves them out. */}
                  {person.listOnly ? <Badge>Mailing list</Badge> : null}
                </PersonRoleChips>
              }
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
            {newTrip || person.account || recordMenu ? (
              <div className="flex items-center justify-end gap-2">
                {newTrip ? (
                  <Button asChild size="pill" className="h-11 min-w-0 flex-1 sm:flex-none">
                    <Link href={newTripHref({ customerId: person.customer!.id })}>
                      <Plus />
                      <span className="truncate">New trip for {person.firstName}</span>
                    </Link>
                  </Button>
                ) : null}
                {person.account ? (
                  <UserActionsMenu
                    userId={person.account.id}
                    name={person.name}
                    signIn={person.account.signInState}
                    deactivated={person.account.deactivated}
                    canDelete={person.can.delete}
                    deleteBlockedBy={person.can.deleteBlockedBy}
                    guestRecordId={person.customer?.id ?? null}
                    openTrips={person.brokerOpenTrips}
                    isSelf={person.can.isSelf}
                    canChangeLogin={person.can.editLogin}
                    canDeactivate={person.can.deactivate}
                    canGiveJobs={person.can.crewJobs}
                    captainStatus={person.account.captainStatus}
                    crewStatus={person.account.crewStatus}
                    isCaptain={person.account.roles.includes("captain")}
                    isCrew={person.account.roles.includes("crew")}
                    jobs={person.jobs}
                    openPromote={promote}
                  />
                ) : recordMenu && person.kind === "broker" ? (
                  <RecordActionsMenu
                    kind="broker"
                    id={person.id}
                    name={person.name}
                    deactivated={person.deactivated}
                    canDeactivate={person.can.deactivateRecord}
                    canDelete={person.can.delete}
                  />
                ) : recordMenu && person.customer ? (
                  <RecordActionsMenu
                    kind="guest"
                    id={person.customer.id}
                    name={person.name}
                    canDelete={person.can.delete}
                    deleteBlockedBy={person.can.deleteBlockedBy}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
          {/* Copied from here, edited on the Details rows. */}
          {mailableEmail(person.email) || phone ? (
            <ContactLine email={person.email} phone={phone} assignee={null} />
          ) : null}
          {person.deactivated && (person.account || person.kind === "broker") ? (
            <p className="border-t border-glass-border px-5 py-3 text-sm text-muted-foreground">
              {person.account ? "They can't sign in." : "Deactivated."}{" "}
              {(person.account ? person.can.editLogin : person.can.deactivateRecord)
                ? "Reactivate them from the ⋯ menu."
                : "A super admin can reactivate them."}
            </p>
          ) : null}
        </GlassHero>

        <GlassColumns
          split="7/5"
          sideFirst={storyFirst}
          sticky
          side={<PersonStory tabs={tabs} initial={initial} />}
          sideLabel="Activity"
        >
          <PersonDetails person={person} />
          <PersonLogin person={person} />
          {person.brokerPanel ? (
            <PersonBrokerPanel
              personId={person.id}
              panel={person.brokerPanel}
              canEdit={person.can.editCommission}
            />
          ) : null}
          {person.customer ? (
            <PersonConsent
              customer={person.customer}
              canUnsubscribe={person.can.unsubscribe}
              now={now}
            />
          ) : null}
          {person.captain && person.account ? (
            <CaptainDetails userId={person.account.id} captain={person.captain} now={now} />
          ) : null}
          {person.crew?.notes ? <CrewNotes notes={person.crew.notes} /> : null}
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
