import { redirect } from "next/navigation";
import AdminConsoleApp, { type AdminView } from "@/components/admin-console/AdminConsoleApp";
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
  const user = await getCurrentUser();
  if (!user) redirect("/auth");
  const { view } = await searchParams;
  const initialView = validViews.has(view as AdminView) ? (view as AdminView) : "overview";

  if (user.role !== "super_admin") {
    return (
      <main className="mx-auto flex min-h-screen max-w-3xl items-center justify-center p-6 text-center">
        <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Administrator access required</h1>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">This workspace is available only to authorized ApexKadi administrators.</p>
          <a className="mt-6 inline-flex rounded-lg bg-[#C99A2E] px-5 py-3 font-semibold text-[#111827]" href="/dashboard">Back to dashboard</a>
        </section>
      </main>
    );
  }

  if (!user.two_factor_enabled) {
    return (
      <main className="mx-auto flex min-h-screen max-w-3xl items-center justify-center p-6 text-center">
        <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Enable two-step verification</h1>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Administrator access requires the existing email verification step. Enable it in account settings, then sign in again.</p>
          <a className="mt-6 inline-flex rounded-lg bg-[#C99A2E] px-5 py-3 font-semibold text-[#111827]" href="/dashboard?view=settings">Open account security settings</a>
        </section>
      </main>
    );
  }

  return <AdminConsoleApp user={user} initialView={initialView} />;
}
