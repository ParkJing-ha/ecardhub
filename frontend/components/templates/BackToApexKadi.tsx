"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { translate } from "@/lib/i18n";

export default function BackToApexKadi() {
  const { language } = useAppPreferences();

  return (
    <Link
      href="/"
      className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4"
      style={{ color: "var(--accent-text)", textDecoration: "none" }}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      {translate(language, "footer", "backHome")}
    </Link>
  );
}
