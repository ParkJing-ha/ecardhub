
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronDown, Menu, Moon, Sun, X } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAppPreferences } from "../AppPreferencesProvider";
import BackToTop from "./BackToTop";
import styles from "./LandingPage.module.css";
import { allTemplates, type Template } from "@/lib/templates";
import TemplateDecoration from "@/components/templates/TemplateDecoration";

const en = {
  templates: "Templates", how: "How it works", signIn: "Sign in", getStarted: "Get started",
  create: "Create your invitation", explore: "Explore designs",
  heroFirst: "Beautiful invitations.", heroSecond: "Unforgettable moments.",
  heroDescription: "Create and share beautiful digital invitations for every special occasion.",
  templateTitle: "For every special moment.",
  templateIntro: "From the first invitation to the final celebration.",
  wedding: "Weddings", graduation: "Graduations", birthday: "Birthdays", preview: "Preview",
  viewAll: "View all templates",
  productTitle: "Your event. Your style.",
  productDescription: "Choose a design, personalize it and share your invitation with the people who matter. Everything you need, in one place.",
  startDesigning: "Start designing", createStep: "Create", shareStep: "Share", celebrateStep: "Celebrate",
  closeTitle: "Make your next moment special.",
  closeDescription: "Your celebration starts with ApexKadi.",
  contact: "Contact",
  footerNavigation: "Footer navigation",
  footerDescription: "Beautiful invitations and thoughtful event experiences, built for celebrations of every kind.",
  exploreGroup: "Explore", support: "Support", legal: "Legal", supportCenter: "Support center",
  privacy: "Privacy policy", terms: "Terms of service", pricing: "Pricing",
  made: "Made in Tanzania",
  themeLight: "Switch to light theme", themeDark: "Switch to dark theme",
  openMenu: "Open navigation menu", closeMenu: "Close navigation menu",
  heroAlt: "A couple celebrating their wedding in a garden",
  invitationsAlt: "Elegant wedding and graduation invitation designs beside a phone preview",
  previewDialog: "Invitation preview", previewClose: "Close invitation preview",
  previewCta: "Explore all designs",
  invitationTitle: "Your celebration", invitationSub: "You are warmly invited",
  invitationDate: "Date to be announced", invitationPlace: "Add your venue",
};

const sw = {
  templates: "Miundo", how: "Jinsi inavyofanya kazi", signIn: "Ingia", getStarted: "Anza sasa",
  create: "Tengeneza mwaliko", explore: "Tazama miundo",
  heroFirst: "Mialiko mizuri.", heroSecond: "Nyakati za kukumbukwa.",
  heroDescription: "Tengeneza na tuma mialiko mizuri ya kidijitali kwa kila sherehe maalumu.",
  templateTitle: "Kwa kila tukio maalumu.",
  templateIntro: "Kuanzia mwaliko wa kwanza hadi siku ya sherehe.",
  wedding: "Harusi", graduation: "Mahafali", birthday: "Siku za kuzaliwa", preview: "Hakiki",
  viewAll: "Tazama miundo yote",
  productTitle: "Tukio lako. Mtindo wako.",
  productDescription: "Chagua muundo, ubinafsishe na utume mwaliko kwa watu wako muhimu. Kila kitu unachohitaji, sehemu moja.",
  startDesigning: "Anza kubuni", createStep: "Tengeneza", shareStep: "Tuma", celebrateStep: "Sherehekea",
  closeTitle: "Fanya tukio lako lijalo liwe maalumu.",
  closeDescription: "Sherehe yako inaanza na ApexKadi.",
  contact: "Wasiliana nasi",
  footerNavigation: "Menyu ya chini",
  footerDescription: "Mialiko mizuri na zana za kuratibu sherehe za kila aina.",
  exploreGroup: "Gundua", support: "Msaada", legal: "Sheria", supportCenter: "Kituo cha msaada",
  privacy: "Sera ya faragha", terms: "Masharti ya huduma", pricing: "Bei",
  made: "Imetengenezwa Tanzania",
  themeLight: "Washa mandhari angavu", themeDark: "Washa mandhari ya giza",
  openMenu: "Fungua menyu ya urambazaji", closeMenu: "Funga menyu ya urambazaji",
  heroAlt: "Wanandoa wakisherehekea harusi yao bustanini",
  invitationsAlt: "Miundo mizuri ya mialiko ya harusi na mahafali pamoja na mfano wa simu",
  previewDialog: "Hakiki ya mwaliko", previewClose: "Funga hakiki ya mwaliko",
  previewCta: "Tazama miundo yote",
  invitationTitle: "Sherehe yako", invitationSub: "Unaalikwa kwa furaha",
  invitationDate: "Tarehe itatangazwa", invitationPlace: "Ongeza eneo",
};

type LandingCopy = typeof en;
type FeaturedCategory = {
  key: "Wedding" | "Graduation" | "Birthday";
  label: string;
  stage: string;
};
const categoryNamesSw: Partial<Record<Template["category"], string>> = {
  Wedding: "Harusi",
  Graduation: "Mahafali",
  Birthday: "Siku ya kuzaliwa",
  "Kitchen Party": "Sherehe ya jikoni",
  Holiday: "Sikukuu",
  Anniversary: "Maadhimisho",
  "Send-off": "Send-off",
  "Custom Ceremony": "Sherehe maalumu",
};

function categoryLabel(category: Template["category"], language: "en" | "sw") {
  return language === "sw" ? categoryNamesSw[category] ?? category : category;
}

function InvitationArtwork({
  template, title, subtitle, date, place, language, compact = false,
}: {
  template: Template; title: string; subtitle: string; date: string; place: string;
  language: "en" | "sw"; compact?: boolean;
}) {
  const serif = /inter|arial|helvetica|roboto|outfit|sans/i.test(template.font_family)
    ? "Arial, sans-serif" : "Georgia, serif";
  const background = template.image_data_url
    ? "linear-gradient(180deg, " + template.background_color + "22, " + template.background_color + "44), url(" + template.image_data_url + ") center / cover no-repeat"
    : template.background_color;

  return (
    <div
      className={[styles.artwork, compact ? styles.artworkCompact : ""].filter(Boolean).join(" ")}
      role="img"
      aria-label={template.name + " invitation design"}
      style={{
        background, color: template.text_color, fontFamily: serif,
        "--art-primary": template.primary_color, "--art-accent": template.accent_color,
      } as React.CSSProperties}
    >
      {!template.image_data_url && (
        <TemplateDecoration layout={template.layout} primary={template.primary_color} accent={template.accent_color} />
      )}
      <div className={styles.artworkContent}>
        <span className={styles.artworkCategory}>{categoryLabel(template.category, language)}</span>
        <span className={styles.artworkRule} />
        <span className={styles.artworkTitle}>{title}</span>
        <span className={styles.artworkSubtitle}>{subtitle}</span>
        <span className={styles.artworkDivider} aria-hidden="true"><i /><i /><i /></span>
        <span className={styles.artworkDetails}>{date}</span>
        <span className={styles.artworkPlace}>{place}</span>
      </div>
    </div>
  );
}

function TemplatePreviewDialog({
  template, copy, language, onClose,
}: { template: Template | null; copy: LandingCopy; language: "en" | "sw"; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (template && !dialog.open) dialog.showModal();
    if (!template && dialog.open) dialog.close();
  }, [template]);

  return (
    <dialog
      ref={dialogRef}
      className={styles.previewDialog}
      aria-labelledby="template-preview-title"
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      {template && (
        <div className={styles.previewDialogContent}>
          <div className={styles.previewDialogHeader}>
            <div>
              <p>{copy.previewDialog}</p>
              <h2 id="template-preview-title">{template.name}</h2>
              <span>{categoryLabel(template.category, language)} · {template.style}</span>
            </div>
            <button type="button" className={styles.previewClose} aria-label={copy.previewClose} onClick={onClose}>
              <X size={20} />
            </button>
          </div>
          <div className={styles.previewDialogArt}>
            <InvitationArtwork
              template={template} title={copy.invitationTitle} subtitle={copy.invitationSub}
              date={copy.invitationDate} place={copy.invitationPlace} language={language}
            />
          </div>
          <Link
            className={styles.previewDialogCta}
            href={"/templates?category=" + encodeURIComponent(template.category)}
            onClick={onClose}
          >
            {copy.previewCta}<ArrowRight size={17} />
          </Link>
        </div>
      )}
    </dialog>
  );
}

export default function LandingPage() {
  const { language, resolvedTheme, setLanguage, setTheme, t } = useAppPreferences();
  const copy = language === "sw" ? sw : en;
  const registerHref = "/auth?mode=register&next=/dashboard?view=create-event";
  const loginHref = "/auth?mode=login";
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState<Template | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const templates = useMemo(() => allTemplates(), []);

  const featuredCategories: FeaturedCategory[] = [
    { key: "Wedding", label: copy.wedding, stage: styles.stageWedding },
    { key: "Graduation", label: copy.graduation, stage: styles.stageGraduation },
    { key: "Birthday", label: copy.birthday, stage: styles.stageBirthday },
  ];
  const featuredTemplates = featuredCategories
    .map((category) => ({ ...category, template: templates.find((item) => item.category === category.key) }))
    .filter((item): item is FeaturedCategory & { template: Template } => Boolean(item.template));

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const navItems = [
    { label: copy.templates, href: "#templates" },
    { label: copy.how, href: "#how" },
  ];

  return (
    <div className={styles.landing}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href="/" aria-label="ApexKadi home">
            <BrandLogo size={39} /><span>ApexKadi</span>
          </Link>

          <nav className={styles.desktopNav} aria-label={language === "sw" ? "Urambazaji mkuu" : "Main navigation"}>
            {navItems.map((item) => <Link key={item.href} href={item.href}>{item.label}</Link>)}
          </nav>

          <div className={styles.headerActions}>
            <div className={styles.languageSwitch} role="group" aria-label={t(language, "common", "language")}>
              {(["en", "sw"] as const).map((item) => (
                <button key={item} type="button" aria-pressed={language === item} onClick={() => setLanguage(item)}>
                  {item.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              className={styles.themeButton}
              type="button"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label={resolvedTheme === "dark" ? copy.themeLight : copy.themeDark}
            >
              {resolvedTheme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <Link href={loginHref} className={styles.signIn}>{copy.signIn}</Link>
            <Link href={registerHref} className={styles.headerCta}>{copy.getStarted}</Link>
            <button
              ref={menuButtonRef}
              className={styles.menuButton}
              type="button"
              aria-label={mobileMenuOpen ? copy.closeMenu : copy.openMenu}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
        {mobileMenuOpen && (
          <nav className={styles.mobileNav} id="mobile-navigation" aria-label={copy.openMenu}>
            {navItems.map((item) => (
              <Link key={item.href} href={item.href} onClick={() => setMobileMenuOpen(false)}>
                {item.label}<ArrowRight size={16} />
              </Link>
            ))}
            <Link href={loginHref} onClick={() => setMobileMenuOpen(false)}>
              {copy.signIn}<ArrowRight size={16} />
            </Link>
            <Link href={registerHref} onClick={() => setMobileMenuOpen(false)}>
              {copy.getStarted}<ArrowRight size={16} />
            </Link>
          </nav>
        )}
      </header>

      <main>
        <section className={styles.hero} id="home">
          <Image
            className={styles.heroPhoto}
            src="/landing/hero.webp"
            alt={copy.heroAlt}
            fill
            priority
            sizes="100vw"
          />
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <h1>{copy.heroFirst}<br /><em>{copy.heroSecond}</em></h1>
              <p className={styles.heroIntro}>{copy.heroDescription}</p>
              <div className={styles.heroActions}>
                <Link href={registerHref} className={styles.primaryButton}>{copy.create}<ArrowRight size={17} /></Link>
                <Link href="#templates" className={styles.secondaryButton}>{copy.explore}<ChevronDown size={17} /></Link>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.templates} id="templates">
          <div className={styles.templatesInner}>
            <div className={styles.sectionHead}>
              <h2>{copy.templateTitle}</h2>
              <p>{copy.templateIntro}</p>
            </div>
            <div className={styles.templateGrid} aria-label={copy.templates}>
              {featuredTemplates.map(({ key, label, stage, template }) => (
                <button
                  className={styles.templateItem}
                  key={key}
                  type="button"
                  onClick={() => setPreviewTemplate(template)}
                  aria-label={copy.preview + ": " + label}
                  aria-haspopup="dialog"
                >
                  <span className={[styles.previewStage, stage].join(" ")}>
                    <span className={styles.templateArtwork}>
                      <InvitationArtwork
                        template={template} title={copy.invitationTitle} subtitle={copy.invitationSub}
                        date={copy.invitationDate} place={copy.invitationPlace} language={language} compact
                      />
                    </span>
                  </span>
                  <span className={styles.templateCaption}>
                    <strong>{label}</strong>
                    <span>{copy.preview}<ArrowRight size={15} /></span>
                  </span>
                </button>
              ))}
            </div>
            <div className={styles.galleryAction}>
              <Link href="/templates" className={styles.textLink}>{copy.viewAll}<ArrowRight size={17} /></Link>
            </div>
          </div>
        </section>

        <section className={styles.product} id="how">
          <Image
            className={styles.productImage}
            src="/landing/invitations.webp"
            alt={copy.invitationsAlt}
            width={1536}
            height={1024}
            sizes="(max-width: 750px) 100vw, 55vw"
          />
          <div className={styles.productCopy}>
            <h2>{copy.productTitle}</h2>
            <p>{copy.productDescription}</p>
            <Link href={registerHref} className={styles.outlineButton}>
              {copy.startDesigning}<ArrowRight size={17} />
            </Link>
            <div className={styles.productSteps} aria-label={copy.how}>
              {[copy.createStep, copy.shareStep, copy.celebrateStep].map((step) => (
                <span key={step}><i aria-hidden="true" />{step}</span>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.finalCta}>
          <div className={styles.finalInner}>
            <div><h2>{copy.closeTitle}</h2><p>{copy.closeDescription}</p></div>
            <Link href={registerHref} className={styles.finalButton}>
              {copy.create}
            </Link>
          </div>
        </section>
      </main>

      <TemplatePreviewDialog template={previewTemplate} copy={copy} language={language} onClose={() => setPreviewTemplate(null)} />

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <Link className={styles.footerBrand} href="/" aria-label="ApexKadi home">
            <BrandLogo size={32} /><span>ApexKadi</span>
          </Link>
          <nav className={styles.footerLinks} aria-label={copy.footerNavigation}>
            <Link href="/contact">{copy.contact}</Link>
            <Link href="/templates">{copy.templates}</Link>
            <Link href="/legal">{copy.legal}</Link>
          </nav>
          <span className={styles.footerCopyright}>© {new Date().getFullYear()} ApexKadi</span>
        </div>
      </footer>
      <BackToTop />
    </div>
  );
}
