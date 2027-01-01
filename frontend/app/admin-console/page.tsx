import { redirect } from "next/navigation";
import AdminConsoleApp, { type AdminView } from "@/components/admin-console/AdminConsoleApp";
import AdminAccessDenied from "@/components/admin-console/AdminAccessDenied";
import { getAdminCurrentUser } from "@/lib/admin-session";
import { getCurrentUser } from "@/lib/session";

const validViews = new Set<AdminView>([
  "overview", "users", "events", "templates", "invitations", "payments", "wallets",
  "contributions", "pricing", "analytics", "support", "notifications", "security",
  "audit-logs", "system-health", "settings",
]);

export default async function AdminConsolePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const initialView = validViews.has(view as AdminView) ? (view as AdminView) : "overview";
  const user = await getAdminCurrentUser();
  if (!user) {
    const existingUser = await getCurrentUser();
    if (existingUser && existingUser.role !== "super_admin") return <AdminAccessDenied />;
    redirect("/admin-console/login");
  }
  if (user.role !== "super_admin") return <AdminAccessDenied />;
  if (!user.two_factor_enabled) redirect("/admin-console/login?security=setup");

  return <AdminConsoleApp user={user} initialView={initialView} />;
}
