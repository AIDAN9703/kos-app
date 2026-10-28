"use client";

import { useRouter } from "next/navigation";

import { updatePolicyAction } from "@/features/app-settings/app-settings.actions";
import { SettingsTabs } from "@/features/settings/components/SettingsTabs";
import { EditableField } from "@/shared/components/EditableField";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import type { Policy } from "@/shared/domain/policy";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatCents } from "@/shared/money";

type NumberKey = Exclude<keyof Policy, "mailingAddress" | "updatedAt">;

/** How each number is typed and read: percents are stored in basis points, money in cents. */
type Unit = "percent" | "days" | "hours" | "dollars";

interface Row {
  key: NumberKey;
  label: string;
  unit: Unit;
  description: string;
  /** Read-mode text for the stored value. */
  show: (value: number) => string;
}

const percent = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Payments",
    rows: [
      {
        key: "serviceFeeBps",
        label: "Service fee",
        unit: "percent",
        description: "Added to every trip as its own line, on the charter, cleaning and add-ons after any discount.",
        show: percent,
      },
      {
        key: "depositBps",
        label: "Deposit",
        unit: "percent",
        description: "What a guest pays to reserve before the balance is due. 100% means paid in full.",
        show: percent,
      },
      {
        key: "balanceDueDays",
        label: "Balance due",
        unit: "days",
        description: "Days before the trip the rest is due. From then on, reserving means paying in full.",
        show: (n) => `${plural(n, "day")} before the trip`,
      },
      {
        key: "balanceReminderDays",
        label: "Balance reminder",
        unit: "days",
        description: "Days before the due date the guest gets a reminder to pay the balance.",
        show: (n) => `${plural(n, "day")} before it's due`,
      },
    ],
  },
  {
    title: "Quotes and alerts",
    rows: [
      {
        key: "quoteHoldHours",
        label: "Quote hold",
        unit: "hours",
        description: "How long a sent quote holds the boat's time. Staff can extend a hold on the trip.",
        show: (n) => plural(n, "hour"),
      },
      {
        key: "notConfirmedAlertHours",
        label: "Not-confirmed alert",
        unit: "hours",
        description: "The team is alerted when a booked trip still has a boat without its owner's OK or a captain this close to the start.",
        show: (n) => `${plural(n, "hour")} before the trip`,
      },
      {
        key: "ownerAnswerHours",
        label: "Owner's answer window",
        unit: "hours",
        description: "How long an owner has to say yes to a trip more than 7 days out. Closer trips get 8 hours, or 2 inside 48 hours.",
        show: (n) => plural(n, "hour"),
      },
    ],
  },
  {
    title: "Pricing",
    rows: [
      {
        key: "brokerMaxDiscountBps",
        label: "Broker discount limit",
        unit: "percent",
        description: "The most a broker can take off a trip, as a share of its price before the discount. Admins have no limit.",
        show: percent,
      },
      {
        key: "priceRoundingCents",
        label: "Guest price rounding",
        unit: "dollars",
        description: "Guest prices worked out from an owner's net (net plus the boat's markup) round up to this step.",
        show: (n) => formatCents(n, { showZeroCents: false }),
      },
    ],
  },
];

const UNIT_HINT: Record<Unit, string> = {
  percent: "Percent, e.g. 3.99",
  days: "Days",
  hours: "Hours",
  dollars: "Dollars, e.g. 5",
};

/** The stored value as it's typed in the row's input. */
function toInput(unit: Unit, value: number): string {
  if (unit === "percent") return String(Number((value / 100).toFixed(2)));
  if (unit === "dollars") return String(Number((value / 100).toFixed(2)));
  return String(value);
}

/** What was typed, as the stored integer; null when it isn't a number. */
function fromInput(unit: Unit, raw: string | null): number | null {
  const text = (raw ?? "").replace(/[%$,\s]/g, "");
  if (text === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return unit === "percent" || unit === "dollars" ? Math.round(n * 100) : n;
}

export function AdminSettingsClient({ policy }: { policy: Policy }) {
  const router = useRouter();

  async function save(patch: Partial<Policy>): Promise<ActionResponse<null>> {
    const result = await updatePolicyAction(patch);
    if (!result.success) return { success: false, error: result.error, fieldErrors: result.fieldErrors };
    router.refresh();
    return { success: true, data: null };
  }

  return (
    // Compact like the other Settings tabs, so the title and tabs stay put between them.
    <GlassPage compact>
      <GlassHeader title="Settings" />
      <SettingsTabs />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {GROUPS.map((group) => (
          <GlassPanel key={group.title} title={group.title} className="gap-0">
            {group.rows.map((row) => (
              <EditableField
                key={row.key}
                label={row.label}
                description={row.description}
                fields={[{ key: row.key, label: UNIT_HINT[row.unit], required: true }]}
                values={{ [row.key]: toInput(row.unit, policy[row.key]) }}
                displayValue={row.show(policy[row.key])}
                onSave={async (values) => {
                  const value = fromInput(row.unit, values[row.key]);
                  if (value === null) return { success: false, error: "Enter a number." };
                  return save({ [row.key]: value });
                }}
              />
            ))}
          </GlassPanel>
        ))}

        <GlassPanel title="Marketing email" className="gap-0">
          <EditableField
            label="Mailing address"
            description="The postal address every marketing email carries in its footer."
            fields={[{ key: "mailingAddress", label: "Address", type: "textarea" }]}
            values={{ mailingAddress: policy.mailingAddress }}
            onSave={(values) => save({ mailingAddress: values.mailingAddress })}
          />
        </GlassPanel>
      </div>

      <p className="mt-4 text-xs text-muted-foreground">
        New numbers apply to trips priced from now on; each trip keeps the numbers it was priced with.{" "}
        {policy.updatedAt
          ? `Last changed ${policy.updatedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.`
          : "Nothing has been changed yet."}
      </p>
    </GlassPage>
  );
}
