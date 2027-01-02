"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import AdminAccessDenied from "@/components/admin-console/AdminAccessDenied";

type RefreshState = "loading" | "retry" | "denied";

export default function AdminSessionRefreshGate() {
  const router = useRouter();
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const [state, setState] = useState<RefreshState>("loading");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin-console/auth/refresh/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      if (response.status === 401) {
        router.replace("/admin-console/login");
        return;
      }
      if (response.status === 403) {
        setState("denied");
        return;
      }
      if (!response.ok) {
        setState("retry");
        return;
      }
      router.refresh();
    } catch {
      setState("retry");
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  if (state === "denied") return <AdminAccessDenied />;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fffdf8] px-5 py-10 text-[#111827] dark:bg-[#0d1624] dark:text-[#f8f5ed]">
      <section className="w-full max-w-md rounded-2xl border border-[#e5e1d8] bg-white p-7 text-center shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:p-9" aria-live="polite">
        <span className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-[#c99a2e]/15 text-[#9a711b] dark:text-[#f0cf86]">
          {state === "loading" ? <LoaderCircle className="animate-spin" size={23} aria-hidden="true" /> : <ShieldCheck size={23} aria-hidden="true" />}
        </span>
        <h1 className="text-xl font-semibold">{sw ? "Inathibitisha kikao cha msimamizi" : "Verifying administrator session"}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
          {state === "loading"
            ? (sw ? "Tafadhali subiri tunapohuisha ufikiaji wako salama." : "Please wait while we securely renew your access.")
            : (sw ? "Kikao hakikuweza kuhakikiwa. Angalia muunganisho kisha ujaribu tena." : "We could not verify your session. Check your connection and try again.")}
        </p>
        {state === "retry" && (
          <button type="button" onClick={() => { setState("loading"); void refresh(); }} className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#c99a2e] px-5 text-sm font-semibold text-[#111827] transition hover:bg-[#b78a25] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9a711b]">
            <RefreshCw size={16} aria-hidden="true" />
            {sw ? "Jaribu tena" : "Try again"}
          </button>
        )}
      </section>
    </main>
  );
}
