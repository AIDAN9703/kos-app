import { PeriodControls } from "@/features/money/components/PeriodControls";
import {
  getCashPosition,
  getDashboardBrokers,
  getDashboardPeriod,
  getDashboardPerformance,
  getDashboardSources,
  getUpcomingTrips,
} from "@/features/reports/dashboard.data";
import { BrokerCommissionsPanel } from "./BrokerCommissionsPanel";
import { CashPositionPanel } from "./CashPositionPanel";
import { dashboardHref } from "./dashboard-href";
import { OwnerPayoutsPanel } from "./OwnerPayoutsPanel";
import { PerformancePanel } from "./PerformancePanel";
import { SourcesPanel } from "./SourcesPanel";
import { UpcomingTripsPanel } from "./UpcomingTripsPanel";

/**
 * The dashboard's blocks, each reading its own door so it loads, and fails,
 * on its own (the page wraps each in Suspense and a BlockBoundary). The
 * period blocks take the link's ?period and ?region; the doors read the
 * period and regions once per request for all of them.
 */

type DashboardParams = { period?: unknown; region?: unknown };

export async function PeriodBlock({ params }: { params: DashboardParams }) {
  const data = await getDashboardPeriod(params);
  return (
    <PeriodControls
      split
      period={data.period}
      regionId={data.regionId}
      regions={data.regions}
      href={dashboardHref}
      page="Dashboard"
    />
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

/** Whether the link picked a region: the side's figures are every region's, so they say so then. */
async function regionPicked(params: DashboardParams) {
  return (await getDashboardPeriod(params)).regionId !== null;
}

export async function CashBlock({ params }: { params: DashboardParams }) {
  const [data, allRegions] = await Promise.all([getCashPosition(), regionPicked(params)]);
  return <CashPositionPanel data={data} allRegions={allRegions} />;
}

export async function OwnerPayoutsBlock({ params }: { params: DashboardParams }) {
  const [data, allRegions] = await Promise.all([getCashPosition(), regionPicked(params)]);
  return <OwnerPayoutsPanel data={data} allRegions={allRegions} />;
}
