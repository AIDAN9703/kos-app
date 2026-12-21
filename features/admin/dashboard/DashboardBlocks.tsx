import { PeriodControls } from "@/features/money/components/PeriodControls";
import {
  getCashPosition,
  getDashboardBrokers,
  getDashboardPeriod,
  getDashboardPerformance,
  getDashboardSources,
  getDashboardTrips,
  getOwnerPayouts,
  getUpcomingTrips,
} from "@/features/reports/dashboard.data";
import { BrokerCommissionsPanel } from "./BrokerCommissionsPanel";
import { CashPositionPanel } from "./CashPositionPanel";
import { dashboardHref } from "./dashboard-href";
import { HideMoneySwitch } from "./HideMoneySwitch";
import { OwnerPayoutsPanel } from "./OwnerPayoutsPanel";
import { PerformancePanel } from "./PerformancePanel";
import { SourcesPanel } from "./SourcesPanel";
import { TripsPanel } from "./TripsPanel";
import { UpcomingTripsPanel } from "./UpcomingTripsPanel";

/**
 * The dashboard's blocks, each reading its own door so it loads, and fails,
 * on its own (the page wraps each in Suspense and a BlockBoundary). The
 * period blocks take the link's ?period and ?region; the doors read the
 * period and regions once per request for all of them. The page mounts only
 * the blocks its plan lists (blocksFor): a money block not mounted never
 * calls its door.
 */

type DashboardParams = { period?: unknown; region?: unknown };

/**
 * The period row, with the Hide money switch at its end when the plan says so
 * (blocksFor's hideMoneySwitch: someone who sees the money).
 */
export async function PeriodBlock({
  params,
  showSwitch,
  hidden,
}: {
  params: DashboardParams;
  /** DashboardPlan.hideMoneySwitch. */
  showSwitch: boolean;
  /** The switch is on (MoneyView.hidden). */
  hidden: boolean;
}) {
  const data = await getDashboardPeriod(params);
  return (
    <PeriodControls
      split
      period={data.period}
      regionId={data.regionId}
      regions={data.regions}
      href={dashboardHref}
      page="Dashboard"
    >
      {showSwitch ? <HideMoneySwitch hidden={hidden} /> : null}
    </PeriodControls>
  );
}

export async function PerformanceBlock({ params }: { params: DashboardParams }) {
  return <PerformancePanel data={await getDashboardPerformance(params)} />;
}

export async function SourcesBlock({ params }: { params: DashboardParams }) {
  return <SourcesPanel data={await getDashboardSources(params)} />;
}

export async function BrokersBlock({ params }: { params: DashboardParams }) {
  return <BrokerCommissionsPanel data={await getDashboardBrokers(params)} />;
}

export async function UpcomingBlock() {
  return <UpcomingTripsPanel data={await getUpcomingTrips()} />;
}

/** The money-free Trips chart: for Operations, and while money is hidden. */
export async function TripsBlock({ params }: { params: DashboardParams }) {
  return <TripsPanel data={await getDashboardTrips(params)} />;
}

/** Whether the link picked a region: the side's figures are every region's, so they say so then. */
async function regionPicked(params: DashboardParams) {
  return (await getDashboardPeriod(params)).regionId !== null;
}

export async function CashBlock({ params }: { params: DashboardParams }) {
  const [data, allRegions] = await Promise.all([getCashPosition(), regionPicked(params)]);
  return <CashPositionPanel data={data} allRegions={allRegions} />;
}

export async function OwnerPayoutsBlock({ params }: { params: DashboardParams }) {
  const [data, allRegions] = await Promise.all([getOwnerPayouts(), regionPicked(params)]);
  return <OwnerPayoutsPanel data={data} allRegions={allRegions} />;
}
