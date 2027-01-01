"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAppPreferences } from "@/components/AppPreferencesProvider";

export default function AdminAccessDenied() {
  const { language } = useAppPreferences();
  const sw = language === "sw";
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fffdf8] p-5 text-[#111827] dark:bg-[#0d1624] dark:text-[#f8f5ed]">
      <section role="alert" className="w-full max-w-lg rounded-2xl border border-[#e5e1d8] bg-white p-7 text-center shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-10">
        <div className="mb-5 flex items-center justify-center gap-2 text-lg font-semibold text-[#805f18] dark:text-[#f0cf86]"><BrandLogo size={34} /><span>ApexKadi</span></div>
        <ShieldAlert className="mx-auto mb-4 text-[#c99a2e]" size={34} aria-hidden="true" />
        <h1 className="text-2xl font-semibold">{sw ? "Huna ruhusa ya kuingia" : "Administrator access required"}</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-300">{sw ? "Akaunti hii haina role ya Super Admin. Admin Console inapatikana kwa wasimamizi walioidhinishwa pekee." : "This account is not authorized for the Admin Console. Access is limited to provisioned Super Admin accounts."}</p>
        <Link href="/admin-console/login" className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#c99a2e] px-5 text-sm font-semibold text-[#111827]">{sw ? "Ingia kama msimamizi" : "Administrator sign-in"}</Link>
      </section>
    </main>
  );
}
