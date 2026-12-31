"use client";

import Link from "next/link";
import { ArrowLeft, Moon, Sparkles, Sun } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import TemplateDecoration from "@/components/templates/TemplateDecoration";
import { allTemplates, type Template } from "@/lib/templates";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import styles from "./AuthLayout.module.css";

const invitationTemplates = allTemplates().slice(0, 3);

function InvitationArtwork({ template, language }: { template: Template; language: "en" | "sw" }) {
  const swahili = language === "sw";
  return (
    <div
      className={styles.invitationArtwork}
      style={{
        background: template.image_data_url
          ? `linear-gradient(180deg, ${template.background_color}22, ${template.background_color}44), url(${template.image_data_url}) center / cover no-repeat`
          : template.background_color,
        color: template.text_color,
        fontFamily: /inter|arial|helvetica|roboto|outfit|sans/i.test(template.font_family) ? "Arial, sans-serif" : "Georgia, serif",
        "--art-primary": template.primary_color,
        "--art-accent": template.accent_color,
      } as React.CSSProperties}
    >
      {!template.image_data_url && <TemplateDecoration layout={template.layout} primary={template.primary_color} accent={template.accent_color} />}
      <div className={styles.invitationArtworkContent}>
        <span className={styles.invitationCategory}>{swahili ? (template.category === "Wedding" ? "Harusi" : template.category === "Graduation" ? "Mahafali" : template.category) : template.category}</span>
        <span className={styles.invitationRule} />
        <strong>{swahili ? "Sherehe yako" : "Your celebration"}</strong>
        <span>{swahili ? "Unaalikwa kwa furaha" : "You are warmly invited"}</span>
        <i aria-hidden="true"><b /><b /><b /></i>
        <small>{swahili ? "Tarehe itatangazwa" : "Date to be announced"}</small>
        <small>{swahili ? "Ongeza eneo" : "Add your venue"}</small>
      </div>
    </div>
  );
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { language, resolvedTheme, setLanguage, setTheme } = useAppPreferences();
  const copy = language === "sw"
    ? { back: "Rudi mwanzo", language: "Lugha", light: "Washa mandhari angavu", dark: "Washa mandhari ya giza", caption: "Mwaliko mzuri huweka hisia ya sherehe" }
    : { back: "Back to Home", language: "Language", light: "Switch to light theme", dark: "Switch to dark theme", caption: "A thoughtful invitation sets the tone" };

  return (
    <div className={styles.authShell}>
      <header className={styles.authHeader}>
        <Link href="/" className={styles.brand} aria-label={language === "sw" ? "Rudi kwenye ukurasa wa mwanzo wa ApexKadi" : "Go to ApexKadi home page"}>
          <BrandLogo size={38} />
          <span>ApexKadi</span>
        </Link>
        <div className={styles.headerActions}>
          <div className={styles.languageSwitch} role="group" aria-label={copy.language}>
            {(["en", "sw"] as const).map((item) => (
              <button key={item} type="button" aria-pressed={language === item} onClick={() => setLanguage(item)}>
                {item.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={styles.themeButton}
            aria-label={resolvedTheme === "dark" ? copy.light : copy.dark}
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          >
            {resolvedTheme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <Link href="/" className={styles.backHome}><ArrowLeft size={16} aria-hidden="true" /><span>{copy.back}</span></Link>
        </div>
      </header>

      <main className={styles.authMain}>
        <aside className={styles.visualPanel} aria-hidden="true">
          <div className={styles.invitationStage}>
            <div className={styles.stageHalo} />
            <div className={`${styles.invitationCard} ${styles.invitationCardBack}`}><InvitationArtwork template={invitationTemplates[2]} language={language} /></div>
            <div className={`${styles.invitationCard} ${styles.invitationCardSide}`}><InvitationArtwork template={invitationTemplates[1]} language={language} /></div>
            <div className={`${styles.invitationCard} ${styles.invitationCardFront}`}><InvitationArtwork template={invitationTemplates[0]} language={language} /></div>
          </div>
          <p className={styles.visualCaption}><Sparkles size={16} />{copy.caption}</p>
        </aside>
        <section className={styles.formPanel} aria-label={language === "sw" ? "Fomu ya akaunti" : "Account form"}>
          {children}
        </section>
      </main>
      <footer className={styles.authFooter}>© {new Date().getFullYear()} ApexKadi</footer>
    </div>
  );
}
