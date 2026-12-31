import { redirect } from "next/navigation";

export default async function LegacyCardBuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ guest?: string }>;
}) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const guestParam = query.guest ? `&guest=${encodeURIComponent(query.guest)}` : "";
  redirect(`/dashboard?view=cards&event=${encodeURIComponent(eventId)}${guestParam}`);
}
