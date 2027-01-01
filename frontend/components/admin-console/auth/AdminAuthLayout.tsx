"use client";

import Link from "next/link";
import { ArrowLeft, KeyRound, Moon, ShieldCheck, Sun } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import styles from "./AdminAuth.module.css";

export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  const { language, resolvedTheme, setLanguage, setTheme } = useAppPreferences();
  const sw = language === "sw";
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand} aria-label={sw ? "Rudi mwanzo wa ApexKadi" : "ApexKadi home"}>
          <BrandLogo size={38} />
          <span>ApexKadi</span>
          <small>{sw ? "KONSOLO YA MSIMAMIZI" : "ADMIN CONSOLE"}</small>
        </Link>
        <div className={styles.headerControls}>
          <div className={styles.languageSwitch} role="group" aria-label={sw ? "Lugha" : "Language"}>
            {(["en", "sw"] as const).map((item) => <button key={item} type="button" aria-pressed={language === item} onClick={() => setLanguage(item)}>{item.toUpperCase()}</button>)}
          </div>
          <button type="button" className={styles.themeButton} aria-label={resolvedTheme === "dark" ? (sw ? "Washa mandhari angavu" : "Switch to light theme") : (sw ? "Washa mandhari ya giza" : "Switch to dark theme")} onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
            {resolvedTheme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
          </button>
          <Link className={styles.homeLink} href="/"><ArrowLeft size={15} aria-hidden="true" /><span>{sw ? "Rudi mwanzo" : "Back to Home"}</span></Link>
        </div>
      </header>
      <main className={styles.main}>
        <aside className={styles.securityPanel} aria-label={sw ? "Usalama wa wasimamizi" : "Administrator security"}>
          <div className={styles.securityPanelTop}>
            <span className={styles.shieldMark}><ShieldCheck size={31} strokeWidth={1.7} aria-hidden="true" /></span>
            <span className={styles.panelEyebrow}>{sw ? "UFIKIAJI ULIOZUIWA" : "RESTRICTED ACCESS"}</span>
          </div>
          <h1>{sw ? "Usimamizi salama wa ApexKadi." : "Secure access to ApexKadi."}</h1>
          <p>{sw ? "Console hii ni kwa wasimamizi walioidhinishwa pekee. Kila kuingia kunathibitishwa kwa hatua mbili." : "This workspace is reserved for authorized administrators. Every sign-in is verified with two-step authentication."}</p>
          <div className={styles.securityRule} />
          <div className={styles.securityNote}><KeyRound size={17} aria-hidden="true" /><span>{sw ? "Mialiko ya admin haifungui dashboard ya Event Host." : "Administrator access stays separate from the Event Host dashboard."}</span></div>
        </aside>
        <section className={styles.formPanel} aria-label={sw ? "Uthibitishaji wa msimamizi" : "Administrator authentication"}>
          {children}
        </section>
      </main>
      <footer className={styles.footer}>© {new Date().getFullYear()} ApexKadi · {sw ? "Ufikiaji wa wasimamizi" : "Administrator access"}</footer>
    </div>
  );
}
