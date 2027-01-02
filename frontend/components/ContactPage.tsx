"use client";

import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Mail, Phone } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import styles from "./ContactPage.module.css";

const content = {
  en: {
    back: "Back to ApexKadi",
    eyebrow: "We’re here to help",
    title: "Contact us",
    intro: "Get in touch with the ApexKadi team for help with your invitations, events, or account.",
    email: "Email",
    emailNote: "Send us a message and our team will get back to you.",
    phone: "Phone",
    phoneNote: "Call us for assistance with ApexKadi.",
    supportTitle: "Support center",
    supportText: "Find help for guest lists, invitations, payments, and QR check-in.",
    supportLink: "Visit support center",
    privacy: "Privacy policy",
    terms: "Terms of service",
  },
  sw: {
    back: "Rudi ApexKadi",
    eyebrow: "Tuko hapa kukusaidia",
    title: "Wasiliana nasi",
    intro: "Wasiliana na timu ya ApexKadi kwa msaada kuhusu mialiko, matukio au akaunti yako.",
    email: "Barua pepe",
    emailNote: "Tutumie ujumbe kupitia barua pepe.",
    phone: "Simu",
    phoneNote: "Tupigie kwa msaada wa ApexKadi.",
    supportTitle: "Kituo cha msaada",
    supportText: "Pata msaada kuhusu orodha ya wageni, mialiko, malipo na QR check-in.",
    supportLink: "Tembelea kituo cha msaada",
    privacy: "Sera ya faragha",
    terms: "Masharti ya huduma",
  },
} as const;

export default function ContactPage() {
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

      <section className={styles.content} aria-labelledby="contact-title">
        <p className={styles.eyebrow}>{copy.eyebrow}</p>
        <h1 id="contact-title">{copy.title}</h1>
        <p className={styles.intro}>{copy.intro}</p>

        <div className={styles.contactGrid}>
          <a className={styles.contactCard} href="mailto:info@apexkadi.co.tz">
            <span className={styles.icon}><Mail size={20} aria-hidden="true" /></span>
            <span className={styles.cardLabel}>{copy.email}</span>
            <strong>info@apexkadi.co.tz</strong>
            <span className={styles.cardNote}>{copy.emailNote}</span>
            <ArrowUpRight className={styles.cardArrow} size={17} aria-hidden="true" />
          </a>
          <a className={styles.contactCard} href="tel:+255749717702">
            <span className={styles.icon}><Phone size={20} aria-hidden="true" /></span>
            <span className={styles.cardLabel}>{copy.phone}</span>
            <strong>+255 749 717 702</strong>
            <span className={styles.cardNote}>{copy.phoneNote}</span>
            <ArrowUpRight className={styles.cardArrow} size={17} aria-hidden="true" />
          </a>
        </div>

        <aside className={styles.supportPanel} aria-labelledby="support-title">
          <div>
            <h2 id="support-title">{copy.supportTitle}</h2>
            <p>{copy.supportText}</p>
          </div>
          <Link href="/support" className={styles.supportLink}>
            {copy.supportLink}<ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </aside>
      </section>

      <footer className={styles.footer}>
        <span>© {new Date().getFullYear()} ApexKadi</span>
        <nav aria-label="Legal">
          <Link href="/privacy">{copy.privacy}</Link>
          <Link href="/terms">{copy.terms}</Link>
        </nav>
      </footer>
    </main>
  );
}
