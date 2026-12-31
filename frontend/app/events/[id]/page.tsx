import { redirect } from "next/navigation";

type LegacyEventPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
};

const CARD_SECTIONS = new Set([
  "overview",
  "guests",
  "invitations",
  "rsvp",
  "contributions",
]);

export default async function LegacyEventPage({
  params,
  searchParams,
}: LegacyEventPageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const tab = query.tab ?? "overview";
  const destination = new URLSearchParams({ event: id });

  if (tab === "checkins" || tab === "ushers") {
    destination.set("view", "qr-verify");
    destination.set("qrTab", tab);
  } else {
    destination.set("view", "cards");
    destination.set("section", CARD_SECTIONS.has(tab) ? tab : "overview");
  }

  redirect(`/dashboard?${destination.toString()}`);
}
