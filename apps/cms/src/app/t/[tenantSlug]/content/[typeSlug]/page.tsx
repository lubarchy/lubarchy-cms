import { EntriesView } from "@/components/studio/entries-view";

export default async function ContentEntriesPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; typeSlug: string }>;
}) {
  const { typeSlug } = await params;
  return <EntriesView typeSlug={decodeURIComponent(typeSlug)} />;
}
