import { notFound } from "next/navigation";
import { getCustomerPage } from "@/features/customers/customers.data";
import { CustomerDetailsCard } from "@/features/customers/components/CustomerDetailsCard";
import { CustomerInquiries, CustomerTrips } from "@/features/customers/components/CustomerRecords";
import { teamDate } from "@/features/customers/components/customer-presentation";
import { ActivityTimeline } from "@/features/inquiries/components/ActivityTimeline";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import config from "@/shared/lib/config";
import { AccessDenied } from "@/shared/lib/errors";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await getCustomerPage(id).catch((error: unknown) => {
    if (error instanceof AccessDenied && error.status === 404) notFound();
    throw error;
  });
  const { customer } = page;
  const now = new Date();
  const stripeHref = customer.stripeCustomerId
    ? `https://dashboard.stripe.com${config.stripeLive ? "" : "/test"}/customers/${customer.stripeCustomerId}`
    : null;

  return (
    <GlassPage>
      <GlassHeader
        back="/admin/customers"
        eyebrow="Customer"
        title={customer.name}
        meta={
          <>
            {customer.company ? <span>{customer.company}</span> : null}
            <span>Customer since {teamDate(customer.createdAt)}</span>
            {page.hasAccount ? (
              <span className="rounded-full bg-glass-inset px-2 py-0.5 text-[11px] font-medium text-foreground/85 ring-1 ring-inset ring-glass-border">
                Has an account
              </span>
            ) : null}
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <CustomerDetailsCard
          customer={customer}
          hasAccount={page.hasAccount}
          canEdit={page.canEdit}
          stripeHref={stripeHref}
        />
        <div className="flex min-w-0 flex-col gap-4">
          <CustomerTrips trips={page.trips} />
          <CustomerInquiries inquiries={page.inquiries} now={now} />
          <ActivityTimeline items={page.timeline} now={now} emptyText="Changes to this customer will show here." />
        </div>
      </div>
    </GlassPage>
  );
}
