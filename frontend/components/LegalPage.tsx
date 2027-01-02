"use client";

import Link from "next/link";
import { ArrowLeft, ArrowUpRight, FileText, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import styles from "./ContactPage.module.css";

const content = {
  en: {
    back: "Back to ApexKadi",
    eyebrow: "ApexKadi information",
    title: "Legal",
    intro: "Review the policies that explain how ApexKadi handles your information and services.",
    privacy: "Privacy policy",
    privacyNote: "How account and event information is handled.",
    terms: "Terms of service",
    termsNote: "The terms for using ApexKadi services.",
  },
  sw: {
    back: "Rudi ApexKadi",
    eyebrow: "Taarifa za ApexKadi",
    title: "Sheria",
    intro: "Soma sera zinazoeleza namna ApexKadi inavyoshughulikia taarifa na huduma zake.",
    privacy: "Sera ya faragha",
    privacyNote: "Namna taarifa za akaunti na tukio zinavyoshughulikiwa.",
    terms: "Masharti ya huduma",
    termsNote: "Masharti ya kutumia huduma za ApexKadi.",
  },
} as const;

export default function LegalPage() {
  const { language } = useAppPreferences();
  const copy = content[language];

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" aria-label="ApexKadi home">
          <BrandLogo size={36} />
          <span>ApexKadi</span>
        </Link>
        <Link className={styles.backLink} href="/">
          <ArrowLeft size={16} aria-hidden="true" />
          {copy.back}
        </Link>
      </header>

      <section className={styles.content} aria-labelledby="legal-title">
        <p className={styles.eyebrow}>{copy.eyebrow}</p>
        <h1 id="legal-title">{copy.title}</h1>
        <p className={styles.intro}>{copy.intro}</p>
        <div className={styles.contactGrid}>
          <Link className={styles.contactCard} href="/privacy">
            <span className={styles.icon}><ShieldCheck size={20} aria-hidden="true" /></span>
            <strong>{copy.privacy}</strong>
            <span className={styles.cardNote}>{copy.privacyNote}</span>
            <ArrowUpRight className={styles.cardArrow} size={17} aria-hidden="true" />
          </Link>
          <Link className={styles.contactCard} href="/terms">
            <span className={styles.icon}><FileText size={20} aria-hidden="true" /></span>
            <strong>{copy.terms}</strong>
            <span className={styles.cardNote}>{copy.termsNote}</span>
            <ArrowUpRight className={styles.cardArrow} size={17} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <footer className={styles.footer}>
        <span>© {new Date().getFullYear()} ApexKadi</span>
        <Link href="/contact">{language === "sw" ? "Wasiliana nasi" : "Contact"}</Link>
      </footer>
    </main>
  );
}
