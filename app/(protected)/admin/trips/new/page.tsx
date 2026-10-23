import { ComposerScreen } from "@/features/trips/components/composer/ComposerScreen";

type SearchParams = Record<string, string | string[] | undefined>;

/** A new trip, or an inquiry turned into one (?inquiryId=). */
export default async function NewTripPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <ComposerScreen params={await searchParams} path="/admin/trips/new" />;
}
