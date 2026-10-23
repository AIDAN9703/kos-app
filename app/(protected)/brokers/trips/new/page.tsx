import { ComposerScreen } from "@/features/trips/components/composer/ComposerScreen";

type SearchParams = Record<string, string | string[] | undefined>;

/** A broker's new trip, or their inquiry turned into one (?inquiryId=). */
export default async function BrokerNewTripPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return <ComposerScreen params={await searchParams} path="/brokers/trips/new" />;
}
