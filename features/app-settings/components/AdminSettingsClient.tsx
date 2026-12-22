"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { updatePolicyAction } from "@/features/app-settings/app-settings.actions";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { EditableField, type EditableFieldSpec } from "@/shared/components/EditableField";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { ADMIN_SETTINGS_AREA, mayAny } from "@/shared/lib/constants/navigation-data";
import type { Policy } from "@/shared/domain/policy";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatCents } from "@/shared/money";
import { plural } from "@/shared/lib/utils/plural";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords } from "@/shared/domain/when-words";
import { formatBps } from "@/shared/money/cents";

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

/** "Wed, Oct 28", with the year when it isn't this one, in the team's zone (the same on the server and in the browser). */

interface Group {
  title: string;
  /**
   * Which of the two stacks it's in: Payments on its own, the shorter two
   * beside it, so the columns end near each other.
   */
  stack: 0 | 1;
  rows: Row[];
}

const GROUPS: Group[] = [
  {
    title: "Payments",
    stack: 0,
    rows: [
      {
        key: "serviceFeeBps",
        label: "Service fee",
        unit: "percent",
        description:
          "Added to every trip as its own line, on the charter, cleaning and add-ons after any discount.",
        show: formatBps,
      },
      {
        key: "depositBps",
        label: "Deposit",
        unit: "percent",
        description:
          "What a guest pays to reserve before the balance is due. 100% means paid in full.",
        show: formatBps,
      },
      {
        key: "balanceDueDays",
        label: "Balance due",
        unit: "days",
        description:
          "Days before the trip the rest is due. From then on, reserving means paying in full.",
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
    stack: 1,
    rows: [
      {
        key: "quoteHoldHours",
        label: "Quote hold",
        unit: "hours",
        description:
          "How long a sent quote holds the boat's time. Staff can extend a hold on the trip.",
        show: (n) => plural(n, "hour"),
      },
      {
        key: "notConfirmedAlertHours",
        label: "Not-confirmed alert",
        unit: "hours",
        description:
          "The team is alerted when a booked trip still has a boat without its owner's OK or a captain this close to the start.",
        show: (n) => `${plural(n, "hour")} before the trip`,
      },
      {
        key: "ownerAnswerHours",
        label: "Owner's answer window",
        unit: "hours",
        description:
          "How long an owner has to say yes to a trip more than 7 days out. Closer trips get 8 hours, or 2 inside 48 hours.",
        show: (n) => plural(n, "hour"),
      },
    ],
  },
  {
    title: "Pricing",
    stack: 1,
    rows: [
      {
        key: "priceRoundingCents",
        label: "Guest price rounding",
        unit: "dollars",
        description:
          "Guest prices worked out from an owner's net (net plus the boat's markup) round up to this step.",
        show: (n) => formatCents(n, { showZeroCents: false }),
      },
    ],
  },
];

/**
 * The open row's input: what it's in, with an example as the placeholder, and
 * the phone's number keypad (decimal where a fraction makes sense).
 */
const UNIT_FIELD: Record<Unit, Omit<EditableFieldSpec, "key">> = {
  percent: { label: "Percent", placeholder: "3.99", inputMode: "decimal" },
  days: { label: "Days", placeholder: "7", inputMode: "numeric" },
  hours: { label: "Hours", placeholder: "48", inputMode: "numeric" },
  dollars: { label: "Dollars", placeholder: "5", type: "money" },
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

/** Settings > Business rules: each number on its row, read-only without `canEdit` (a super admin's). */
export function AdminSettingsClient({ policy, canEdit }: { policy: Policy; canEdit: boolean }) {
  const router = useRouter();
  // The mailing address is set on Marketing > Campaigns: pointed to only for a role that
  // opens it.
  const opensCampaigns = mayAny(useAdminCan(), ADMIN_PAGE_ACCESS.campaigns);

  async function save(patch: Partial<Policy>): Promise<ActionResponse<null>> {
    const result = await updatePolicyAction(patch);
    if (!result.success)
      return { success: false, error: result.error, fieldErrors: result.fieldErrors };
    router.refresh();
    return { success: true, data: null };
  }

  const panel = (group: Group) => (
    <GlassPanel
      key={group.title}
      title={group.title}
      aside={canEdit ? null : <span className="text-[13px] text-muted-foreground">Read-only</span>}
      rows
    >
      {group.rows.map((row) => (
        <EditableField
          key={row.key}
          label={row.label}
          description={row.description}
          readOnly={!canEdit}
          fields={[{ key: row.key, ...UNIT_FIELD[row.unit], compact: true, required: true }]}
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
  );

  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader title="Business rules" />

        <div className="flex flex-col gap-5">
          {/*
            Two stacks of their own, not one grid whose rows the panels share, so a short panel
            never stretches to its neighbour's height: GlassColumns' structure, in halves (its
            splits are 8/4 and 7/5). Side by side from xl: beside the settings rail, the column
            at 1024px is too narrow for two.
          */}
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            {([0, 1] as const).map((stack) => (
              <div key={stack} className="flex min-w-0 flex-col gap-5">
                {GROUPS.filter((g) => g.stack === stack).map(panel)}
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
            <p>
              New numbers apply to trips priced from now on; each trip keeps the numbers it was
              priced with.{" "}
              {policy.updatedAt
                ? `Last changed ${dayWords(policy.updatedAt, TEAM_TIMEZONE, new Date())}.`
                : "Nothing has been changed yet."}
            </p>
            {opensCampaigns ? (
              <p>
                The mailing address on marketing emails is set on Marketing &gt;{" "}
                <Link
                  href="/admin/marketing/campaigns"
                  className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                  Campaigns
                </Link>
                , under Sender.
              </p>
            ) : null}
          </div>
        </div>
      </SectionFrame>
    </GlassPage>
  );
}
