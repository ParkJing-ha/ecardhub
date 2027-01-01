"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowRight,
  Check,
  ChevronDown,
  HeartHandshake,
  Mail,
  Menu,
  Moon,
  QrCode,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  UserRoundCheck,
  UsersRound,
  WalletCards,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAppPreferences } from "../AppPreferencesProvider";
import BackToTop from "./BackToTop";
import styles from "./LandingPage.module.css";
import { allTemplates, EVENT_CATEGORIES, type Template } from "@/lib/templates";
import { getTemplates } from "@/lib/data";
import TemplateDecoration from "@/components/templates/TemplateDecoration";

const en = {
  nav: { home: "Home", templates: "Templates", gallery: "Gallery", how: "How it works", features: "Features", pricing: "Pricing", faq: "FAQ" },
  heroLabel: "A considered way to celebrate",
  headline: "Make the invitation part of the celebration.",
  intro: "Create a personal digital invitation, bring your guest list together, and keep every reply in one place.",
  create: "Create an invitation",
  explore: "Explore designs",
  invitation: "A little preview",
  invitationTitle: "Your celebration",
  invitationSub: "You are warmly invited",
  invitationDate: "Date to be announced",
  invitationPlace: "Add your venue",
  mobileLabel: "A lovely day is on the way",
  mobileTitle: "A celebration to remember",
  mobileButton: "View invitation",
  collectionEyebrow: "Made for the moments that matter",
  collectionTitle: "A design for your kind of occasion",
  collectionIntro: "Explore a selection of the invitation designs available in ApexKadi. Open the full collection to see more.",
  all: "All occasions",
  seeAll: "Explore all designs",
  seeAllMobile: "View all designs",
  howEyebrow: "From idea to invitation",
  howTitle: "A simple flow, with the details in hand.",
  howIntro: "Build the invitation, organize the people, then follow what happens next.",
  steps: [
    { title: "Choose a design", text: "Start with an invitation style that suits your event and make it your own." },
    { title: "Add your guests", text: "Keep guest details together and prepare personalized invitations." },
    { title: "Send and follow up", text: "Share invitations, review RSVPs, and check in guests with QR verification." },
  ],
  featureEyebrow: "More than a pretty card",
  featureTitle: "The tools around your invitation, all in one place.",
  featureIntro: "Keep the guest experience connected from the first message to the event day.",
  features: [
    { title: "Personal invitations", text: "Create an event design, then generate guest cards with their details and QR codes.", icon: "invite" },
    { title: "Guest management", text: "Keep your guest list organized and see invitation and RSVP information together.", icon: "guests" },
    { title: "Flexible delivery", text: "Send invitations through supported email, SMS, and WhatsApp channels.", icon: "send" },
    { title: "RSVP tracking", text: "Review guest responses and keep your attendance picture up to date.", icon: "rsvp" },
    { title: "QR check-in", text: "Verify invitation QR codes and record guest check-ins at the event.", icon: "qr" },
    { title: "Contributions", text: "Record and manage event contributions alongside your event details.", icon: "contributions" },
  ],
  workflowLabel: "A calmer way to host",
  workflowTitle: "Make room for the people, not the paperwork.",
  workflowText: "ApexKadi brings invitation design, guests, responses, and event-day check-in into one practical workspace.",
  workflowPoints: ["Personalized guest cards", "RSVPs in one view", "QR verification at the door"],
  workflowCta: "See the invitation designs",
  pricingEyebrow: "Straightforward conversations",
  pricingTitle: "Need current pricing? Let’s talk.",
  pricingText: "Ask us about current plans and delivery costs for the channels you need. We’ll help you understand the options before you get started.",
  pricingCta: "Ask about pricing",
  footerCtaTitle: "Make your next moment unforgettable.",
  footerCtaText: "The celebration starts with an invitation.",
  footerCta: "Create your invitation",
  footerDescription: "Beautiful invitations and thoughtful event experiences, built for celebrations of every kind.",
  footerExplore: "Explore",
  supportCenter: "Support center",
  headerCreate: "Create",
  signIn: "Sign in",
  product: "Product",
  email: "Email ApexKadi",
  support: "Support",
  legal: "Legal",
  privacy: "Privacy policy",
  terms: "Terms of service",
  description: "Digital invitations, guest management, RSVPs, and event check-in in one place.",
  rights: "All rights reserved.",
  made: "Made in Tanzania",
  themeLight: "Switch to light theme",
  themeDark: "Switch to dark theme",
  openMenu: "Open navigation menu",
  closeMenu: "Close navigation menu",
  chooseCategory: "Filter invitation designs by occasion",
  templateAlt: "Invitation design: ",
  previewOpen: "Preview invitation design",
  previewClose: "Close preview",
  previewEyebrow: "Invitation preview",
  previewCta: "Explore all designs",
  trustItems: ["Personal invitations", "Guest management", "Email · SMS · WhatsApp", "RSVP tracking", "QR check-in"],
  faqEyebrow: "A few helpful answers",
  faqTitle: "Questions before you begin?",
  faqs: [
    { question: "Can I browse invitation designs before signing up?", answer: "Yes. Explore the designs here or open the full templates page. You can create an account when you are ready to start an event." },
    { question: "Can I personalize invitations for my guests?", answer: "Yes. Add guests to an event and generate invitation cards that include guest details and a QR code." },
    { question: "How can I send invitations and collect replies?", answer: "ApexKadi supports email, SMS, and WhatsApp delivery. Guest responses are available in the event RSVP view." },
    { question: "How does QR check-in work?", answer: "Use the QR verification dashboard to scan and verify invitation codes, then record guest check-ins." },
    { question: "Where can I find current pricing?", answer: "Contact ApexKadi for current plan and message delivery costs. Public pricing details are not listed here." },
  ],
};

const sw = {
  nav: { home: "Mwanzo", templates: "Miundo", gallery: "Matunzio", how: "Jinsi inavyofanya kazi", features: "Vipengele", pricing: "Bei", faq: "Maswali" },
  heroLabel: "Njia ya kipekee ya kusherehekea",
  headline: "Fanya mwaliko uwe sehemu ya sherehe.",
  intro: "Tengeneza mwaliko binafsi wa kidijitali, kusanya orodha ya wageni, na fuatilia majibu sehemu moja.",
  create: "Tengeneza mwaliko",
  explore: "Tazama miundo",
  invitation: "Hakiki ya mwaliko",
  invitationTitle: "Sherehe yako",
  invitationSub: "Unaalikwa kwa furaha",
  invitationDate: "Tarehe itatangazwa",
  invitationPlace: "Ongeza eneo",
  mobileLabel: "Siku nzuri inakaribia",
  mobileTitle: "Sherehe ya kukumbukwa",
  mobileButton: "Fungua mwaliko",
  collectionEyebrow: "Kwa nyakati zenye maana",
  collectionTitle: "Muundo kwa aina ya sherehe yako",
  collectionIntro: "Tazama baadhi ya miundo ya mialiko inayopatikana ApexKadi. Fungua mkusanyiko mzima kuona mingine.",
  all: "Sherehe zote",
  seeAll: "Tazama miundo yote",
  seeAllMobile: "Tazama miundo yote",
  howEyebrow: "Kutoka wazo hadi mwaliko",
  howTitle: "Mtiririko rahisi, maelezo yote karibu.",
  howIntro: "Tengeneza mwaliko, panga wageni, kisha fuatilia kinachoendelea.",
  steps: [
    { title: "Chagua muundo", text: "Anza na mwonekano unaofaa tukio lako kisha ubadilishe maelezo." },
    { title: "Ongeza wageni", text: "Hifadhi taarifa za wageni pamoja na kuandaa mialiko binafsi." },
    { title: "Tuma na fuatilia", text: "Tuma mialiko, angalia RSVP, na hakiki wageni kwa QR." },
  ],
  featureEyebrow: "Zaidi ya kadi nzuri",
  featureTitle: "Zana za mwaliko wako, sehemu moja.",
  featureIntro: "Unganisha uzoefu wa mgeni kuanzia ujumbe wa kwanza hadi siku ya tukio.",
  features: [
    { title: "Mialiko binafsi", text: "Tengeneza muundo wa tukio, kisha kadi za wageni zenye taarifa zao na QR.", icon: "invite" },
    { title: "Usimamizi wa wageni", text: "Panga orodha ya wageni na uone taarifa za mialiko na RSVP pamoja.", icon: "guests" },
    { title: "Njia mbalimbali za kutuma", text: "Tuma mialiko kwa njia zinazotumika za barua pepe, SMS na WhatsApp.", icon: "send" },
    { title: "Ufuatiliaji wa RSVP", text: "Angalia majibu ya wageni na sasisha hali ya mahudhurio.", icon: "rsvp" },
    { title: "QR ya kuingia", text: "Hakiki QR za mialiko na rekodi wageni wanapoingia kwenye tukio.", icon: "qr" },
    { title: "Michango", text: "Rekodi na simamia michango ya tukio pamoja na taarifa nyingine.", icon: "contributions" },
  ],
  workflowLabel: "Uratibu rahisi wa tukio",
  workflowTitle: "Pata muda wa kuwa na wageni, si makaratasi.",
  workflowText: "ApexKadi inaunganisha muundo wa mwaliko, wageni, majibu na QR ya kuingia kwenye sehemu moja ya kazi.",
  workflowPoints: ["Kadi binafsi kwa wageni", "RSVP sehemu moja", "Hakiki ya QR mlangoni"],
  workflowCta: "Tazama miundo ya mialiko",
  pricingEyebrow: "Mazungumzo yaliyo wazi",
  pricingTitle: "Unahitaji bei za sasa? Tuulize.",
  pricingText: "Wasiliana nasi kuhusu vifurushi na gharama za kutuma kwa njia unazohitaji. Tutakueleza chaguo zilizopo kabla ya kuanza.",
  pricingCta: "Uliza kuhusu bei",
  footerCtaTitle: "Fanya tukio lako lijalo lisilosahaulika.",
  footerCtaText: "Sherehe huanza na mwaliko.",
  footerCta: "Tengeneza mwaliko wako",
  footerDescription: "Mialiko mizuri na zana za kuratibu sherehe za kila aina.",
  footerExplore: "Gundua",
  supportCenter: "Kituo cha msaada",
  headerCreate: "Tengeneza",
  signIn: "Ingia",
  product: "Bidhaa",
  email: "Wasiliana na ApexKadi",
  support: "Msaada",
  legal: "Sheria",
  privacy: "Sera ya faragha",
  terms: "Masharti ya huduma",
  description: "Mialiko ya kidijitali, usimamizi wa wageni, RSVP na check-in sehemu moja.",
  rights: "Haki zote zimehifadhiwa.",
  made: "Imetengenezwa Tanzania",
  themeLight: "Washa mandhari angavu",
  themeDark: "Washa mandhari ya giza",
  openMenu: "Fungua menyu ya urambazaji",
  closeMenu: "Funga menyu ya urambazaji",
  chooseCategory: "Chuja miundo ya mialiko kwa aina ya sherehe",
  templateAlt: "Muundo wa mwaliko: ",
  previewOpen: "Hakiki muundo wa mwaliko",
  previewClose: "Funga hakiki",
  previewEyebrow: "Hakiki ya mwaliko",
  previewCta: "Tazama miundo yote",
  trustItems: ["Mialiko binafsi", "Usimamizi wa wageni", "Barua pepe · SMS · WhatsApp", "Ufuatiliaji wa RSVP", "QR ya kuingia"],
  faqEyebrow: "Majibu machache ya kusaidia",
  faqTitle: "Una maswali kabla ya kuanza?",
  faqs: [
    { question: "Naweza kuangalia miundo kabla ya kujisajili?", answer: "Ndiyo. Tazama miundo hapa au fungua ukurasa wa miundo yote. Unaweza kufungua akaunti ukiwa tayari kuanza tukio." },
    { question: "Naweza kubinafsisha mialiko kwa wageni wangu?", answer: "Ndiyo. Ongeza wageni kwenye tukio na tengeneza kadi za mwaliko zenye taarifa za wageni na QR code." },
    { question: "Ninawezaje kutuma mialiko na kupokea majibu?", answer: "ApexKadi inasaidia kutuma kwa barua pepe, SMS na WhatsApp. Majibu ya wageni yanaonekana kwenye sehemu ya RSVP ya tukio." },
    { question: "Check-in ya QR inafanyaje kazi?", answer: "Tumia dashboard ya QR verification kuscan na kuhakiki misimbo ya mialiko, kisha rekodi wageni wanapoingia." },
    { question: "Naweza kupata wapi bei za sasa?", answer: "Wasiliana na ApexKadi kuhusu bei za sasa za vifurushi na kutuma ujumbe. Bei za umma hazijaorodheshwa hapa." },
  ],
};

type LandingCopy = typeof en;

type FeatureIcon = "invite" | "guests" | "send" | "rsvp" | "qr" | "contributions";

const categoryNamesSw: Partial<Record<Template["category"], string>> = {
  Wedding: "Harusi",
  Graduation: "Mahafali",
  Birthday: "Siku ya kuzaliwa",
  "Kitchen Party": "Sherehe ya jikoni",
  Holiday: "Sikukuu",
  Anniversary: "Maadhimisho",
  "Send-off": "Send-off",
  "Custom Ceremony": "Sherehe maalum",
};

function InvitationArtwork({
  template,
  title,
  subtitle,
  date,
  place,
  language,
  compact = false,
}: {
  template: Template;
  title: string;
  subtitle: string;
  date: string;
  place: string;
  language: "en" | "sw";
  compact?: boolean;
}) {
  const serif = /inter|arial|helvetica|roboto|outfit|sans/i.test(template.font_family)
    ? "Arial, sans-serif"
    : "Georgia, serif";

  return (
    <div
      className={`${styles.artwork} ${compact ? styles.artworkCompact : ""}`}
      role="img"
      style={{
        background: template.image_data_url
          ? `linear-gradient(180deg, ${template.background_color}22, ${template.background_color}44), url(${template.image_data_url}) center / cover no-repeat`
          : template.background_color,
        color: template.text_color,
        fontFamily: serif,
        "--art-primary": template.primary_color,
        "--art-accent": template.accent_color,
      } as React.CSSProperties}
      aria-label={`${title}: ${template.name}`}
    >
      {!template.image_data_url && <TemplateDecoration
        layout={template.layout}
        primary={template.primary_color}
        accent={template.accent_color}
      />}
      <div className={styles.artworkContent}>
        <span className={styles.artworkCategory}>{language === "sw" ? categoryNamesSw[template.category] ?? template.category : template.category}</span>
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

function FeatureVisual({ type, language }: { type: FeatureIcon; language: "en" | "sw" }) {
  const swahili = language === "sw";
  if (type === "invite") {
    return <div className={styles.visualInvite}><Sparkles size={19} /><span>{swahili ? "Kwa furaha, tunakualika" : "With joy, we invite you"}</span><i /><b>{swahili ? "Taarifa za tukio lako" : "Your event details"}</b></div>;
  }
  if (type === "guests") {
    return <div className={styles.visualList}><span><i />{swahili ? "Orodha ya wageni" : "Guest list"}</span><b>{swahili ? "Mgeni" : "Guest"} <small>{swahili ? "Mwaliko tayari" : "Invitation ready"}</small></b><b>{swahili ? "Mgeni" : "Guest"} <small>{swahili ? "Anasubiri jibu" : "Awaiting response"}</small></b></div>;
  }
  if (type === "send") {
    return <div className={styles.visualChannels}><span><Mail size={16} /> Email</span><span><Smartphone size={16} /> SMS</span><span><Send size={16} /> WhatsApp</span></div>;
  }
  if (type === "rsvp") {
    return <div className={styles.visualRsvp}><span>{swahili ? "Jibu limepokelewa" : "Response received"}</span><b><Check size={16} /> {swahili ? "Atahudhuria" : "Attending"}</b><i>{swahili ? "Jibu la mgeni limehifadhiwa" : "Guest response recorded"}</i></div>;
  }
  if (type === "qr") {
    return <div className={styles.visualQr}><QrCode size={52} strokeWidth={1.5} /><span>{swahili ? "Mwaliko umethibitishwa" : "Invitation verified"}</span></div>;
  }
  return <div className={styles.visualContribution}><WalletCards size={24} /><span>{swahili ? "Michango ya tukio" : "Event contributions"}</span><b>{swahili ? "Rekodi · Kagua · Simamia" : "Record · Review · Manage"}</b></div>;
}

function SectionHeading({ eyebrow, title, intro, className = styles.sectionHeading }: { eyebrow: string; title: string; intro?: string; className?: string }) {
  return <div className={className}><p className={styles.sectionEyebrow}>{eyebrow}</p><h2>{title}</h2>{intro && <p>{intro}</p>}</div>;
}

function TrustStrip({ items, language }: { items: string[]; language: "en" | "sw" }) {
  const icons = [Sparkles, UsersRound, Send, UserRoundCheck, QrCode];
  return (
    <section className={styles.trustBand} aria-label={language === "sw" ? "Vipengele vya ApexKadi" : "ApexKadi features"}>
      <div className={styles.trustInner}>
        <span className={styles.trustLabel}>{language === "sw" ? "Kila hatua ya tukio" : "For every part of your event"}</span>
        {items.map((item, index) => {
          const Icon = icons[index];
          return <span className={styles.trustItem} key={item}><Icon size={16} aria-hidden="true" />{item}</span>;
        })}
      </div>
    </section>
  );
}

function FaqSection({ copy }: { copy: LandingCopy }) {
  return (
    <section className={styles.faqSection} id="faq">
      <div className={styles.faqInner}>
        <SectionHeading eyebrow={copy.faqEyebrow} title={copy.faqTitle} className={styles.faqHeading} />
        <div className={styles.faqList}>
          {copy.faqs.map((faq) => (
            <details className={styles.faqItem} key={faq.question}>
              <summary>{faq.question}<ChevronDown size={18} aria-hidden="true" /></summary>
              <p>{faq.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function TemplatePreviewDialog({ template, copy, language, onClose }: { template: Template | null; copy: LandingCopy; language: "en" | "sw"; onClose: () => void }) {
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
      {template && <div className={styles.previewDialogContent}>
        <div className={styles.previewDialogHeader}>
          <div><p className={styles.sectionEyebrow}>{copy.previewEyebrow}</p><h2 id="template-preview-title">{template.name}</h2><p>{language === "sw" ? categoryNamesSw[template.category] ?? template.category : template.category} · {template.style}</p></div>
          <button type="button" className={styles.previewClose} aria-label={copy.previewClose} onClick={onClose}><X size={20} /></button>
        </div>
        <div className={styles.previewDialogArt}>
          <InvitationArtwork template={template} title={copy.invitationTitle} subtitle={copy.invitationSub} date={copy.invitationDate} place={copy.invitationPlace} language={language} />
        </div>
        <Link className={styles.previewDialogCta} href={`/templates?category=${encodeURIComponent(template.category)}`} onClick={onClose}>{copy.previewCta}<ArrowRight size={17} /></Link>
      </div>}
    </dialog>
  );
}

export default function LandingPage() {
  const { language, resolvedTheme, setLanguage, setTheme, t } = useAppPreferences();
  const copy = language === "sw" ? sw : en;
  const registerHref = "/auth?mode=register&next=/dashboard?view=create-event";
  const loginHref = "/auth?mode=login";
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("All");
  const [previewTemplate, setPreviewTemplate] = useState<Template | null>(null);
  const [accountTemplates, setAccountTemplates] = useState<Template[]>([]);
  const templates = useMemo(() => allTemplates(accountTemplates), [accountTemplates]);
  useEffect(() => {
    let active = true;
    getTemplates()
      .then((availableTemplates) => { if (active) setAccountTemplates(availableTemplates); })
      .catch(() => { /* Public visitors still get the built-in invitation designs. */ });
    return () => { active = false; };
  }, []);
  const shownTemplates = useMemo(() => {
    const matches = activeCategory === "All"
      ? templates
      : templates.filter((template) => template.category === activeCategory);
    return matches.slice(0, 4);
  }, [activeCategory, templates]);
  const navItems = [
    { label: copy.nav.home, href: "#home" },
    { label: copy.nav.templates, href: "/templates" },
    { label: copy.nav.gallery, href: "#gallery" },
    { label: copy.nav.how, href: "#how-it-works" },
    { label: copy.nav.pricing, href: "#pricing" },
    { label: copy.nav.faq, href: "#faq" },
  ];
  const featureIcons: Record<FeatureIcon, typeof Sparkles> = { invite: Sparkles, guests: UsersRound, send: Send, rsvp: UserRoundCheck, qr: QrCode, contributions: HeartHandshake };
  const heroTemplate = templates.find((template) => template.id === "preset-0") ?? templates[0];
  const secondaryTemplate = templates.find((template) => template.id === "preset-5") ?? templates[1];
  const thirdTemplate = templates.find((template) => template.id === "preset-2") ?? templates[2];

  return (
    <div className={styles.landing}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href="/" aria-label="ApexKadi home">
            <BrandLogo size={38} />
            <span>ApexKadi</span>
          </Link>

          <nav className={styles.desktopNav} aria-label={language === "sw" ? "Urambazaji mkuu" : "Main navigation"}>
            {navItems.map((item) => (
              <Link key={item.href} href={item.href}>{item.label}</Link>
            ))}
          </nav>

          <div className={styles.headerActions}>
            <div className={styles.languageSwitch} aria-label={t(language, "common", "language")}>
              {(["en", "sw"] as const).map((item) => (
                <button key={item} type="button" aria-pressed={language === item} onClick={() => setLanguage(item)}>{item.toUpperCase()}</button>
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
            <Link href={registerHref} className={styles.headerCta}>{copy.headerCreate}</Link>
            <button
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
              <Link key={item.href} href={item.href} onClick={() => setMobileMenuOpen(false)}>{item.label}<ArrowRight size={16} /></Link>
            ))}
            <Link href={loginHref} onClick={() => setMobileMenuOpen(false)}>{copy.signIn}<ArrowRight size={16} /></Link>
          </nav>
        )}
      </header>

      <main>
        <section className={styles.hero} id="home">
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}><span />{copy.heroLabel}</p>
              <h1>{copy.headline}</h1>
              <p className={styles.heroIntro}>{copy.intro}</p>
              <div className={styles.heroActions}>
                <Link href={registerHref} className={styles.primaryButton}>{copy.create}<ArrowRight size={17} /></Link>
                <Link href="#gallery" className={styles.secondaryButton}>{copy.explore}<ArrowDownRight size={17} /></Link>
              </div>
              <div className={styles.heroNote}><ShieldCheck size={17} /><span>{language === "sw" ? "Mialiko, wageni na majibu ya tukio sehemu moja." : "Invitations, guests, and event responses in one workspace."}</span></div>
            </div>

            <div className={styles.heroStage} aria-label={copy.invitation}>
              <div className={styles.stageHalo} />
              <div className={`${styles.stageCard} ${styles.stageCardBack}`}>
                <InvitationArtwork template={thirdTemplate} title={copy.invitationTitle} subtitle={copy.invitationSub} date={copy.invitationDate} place={copy.invitationPlace} language={language} compact />
              </div>
              <div className={`${styles.stageCard} ${styles.stageCardSide}`}>
                <InvitationArtwork template={secondaryTemplate} title={copy.invitationTitle} subtitle={copy.invitationSub} date={copy.invitationDate} place={copy.invitationPlace} language={language} compact />
              </div>
              <div className={styles.stageCardFront}>
                <InvitationArtwork template={heroTemplate} title={copy.invitationTitle} subtitle={copy.invitationSub} date={copy.invitationDate} place={copy.invitationPlace} language={language} />
              </div>
              <div className={styles.phoneMockup}>
                <div className={styles.phoneTop}><span /><i /></div>
                <div className={styles.phoneScreen}>
                  <div className={styles.phoneImage}><InvitationArtwork template={heroTemplate} title={copy.invitationTitle} subtitle={copy.invitationSub} date={copy.invitationDate} place={copy.invitationPlace} language={language} compact /></div>
                  <span className={styles.phoneMessage}>{copy.mobileLabel}</span>
                  <strong>{copy.mobileTitle}</strong>
                  <span className={styles.phoneCta}>{copy.mobileButton}<ArrowRight size={12} /></span>
                </div>
              </div>
              <div className={styles.previewCaption}><Sparkles size={15} /><span>{copy.invitation}</span></div>
            </div>
          </div>
          <a className={styles.scrollHint} href="#gallery" aria-label={copy.nav.gallery}><ChevronDown size={18} /></a>
        </section>

        <TrustStrip items={copy.trustItems} language={language} />

        <section className={styles.gallerySection} id="gallery">
          <div className={styles.sectionInner}>
            <SectionHeading eyebrow={copy.collectionEyebrow} title={copy.collectionTitle} intro={copy.collectionIntro} />
            <div className={styles.categoryBar} role="group" aria-label={copy.chooseCategory}>
              <button type="button" aria-pressed={activeCategory === "All"} onClick={() => setActiveCategory("All")}>{copy.all}</button>
              {EVENT_CATEGORIES.map((category) => (
                <button key={category} type="button" aria-pressed={activeCategory === category} onClick={() => setActiveCategory(category)}>{language === "sw" ? categoryNamesSw[category] ?? category : category}</button>
              ))}
            </div>
            <div
              className={styles.templateGrid}
              aria-label={language === "sw" ? "Telezesha kuona miundo ya mialiko" : "Swipe to browse invitation designs"}
              tabIndex={0}
              aria-live="polite"
            >
              {shownTemplates.map((template) => (
                <button className={styles.templateTile} key={template.id} type="button" onClick={() => setPreviewTemplate(template)} aria-label={`${copy.previewOpen}: ${template.name}`} aria-haspopup="dialog">
                  <InvitationArtwork template={template} title={copy.invitationTitle} subtitle={copy.invitationSub} date={copy.invitationDate} place={copy.invitationPlace} language={language} compact />
                  <span className={styles.templateTileInfo}><span><strong>{template.name}</strong><small>{language === "sw" ? categoryNamesSw[template.category] ?? template.category : template.category} · {template.style}</small></span><ArrowRight size={17} /></span>
                </button>
              ))}
            </div>
            <div className={styles.galleryAction}><Link href="/templates" className={styles.textLink}><span className={styles.galleryActionDesktopLabel}>{copy.seeAll}</span><span className={styles.galleryActionMobileLabel}>{copy.seeAllMobile}</span><ArrowRight size={17} /></Link></div>
          </div>
        </section>

        <section className={styles.howSection} id="how-it-works">
          <div className={styles.sectionInner}>
            <SectionHeading eyebrow={copy.howEyebrow} title={copy.howTitle} intro={copy.howIntro} />
            <div className={styles.stepsGrid}>
              {copy.steps.map((step, index) => {
                const Icon = [Sparkles, UsersRound, Send][index];
                return (
                  <article className={styles.stepCard} key={step.title}>
                    <span className={styles.stepNumber}>0{index + 1}</span>
                    <span className={styles.stepIcon}><Icon size={22} strokeWidth={1.7} /></span>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className={styles.featureSection} id="features">
          <div className={styles.sectionInner}>
            <SectionHeading eyebrow={copy.featureEyebrow} title={copy.featureTitle} intro={copy.featureIntro} />
            <div className={styles.featureGrid}>
              {copy.features.map((feature) => {
                const Icon = featureIcons[feature.icon as FeatureIcon];
                return (
                  <article className={styles.featureCard} key={feature.title}>
                    <div className={styles.featureTop}><span><Icon size={20} strokeWidth={1.8} /></span><div aria-hidden="true"><FeatureVisual type={feature.icon as FeatureIcon} language={language} /></div></div>
                    <h3>{feature.title}</h3>
                    <p>{feature.text}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className={styles.workflowSection}>
          <div className={styles.workflowInner}>
            <div className={styles.workflowVisual} aria-hidden="true">
              <div className={styles.workflowCard}><InvitationArtwork template={secondaryTemplate} title={copy.invitationTitle} subtitle={copy.invitationSub} date={copy.invitationDate} place={copy.invitationPlace} language={language} compact /></div>
              <div className={styles.workflowCheckins}><QrCode size={23} /><span>{language === "sw" ? "QR imethibitishwa" : "QR verified"}<small>{language === "sw" ? "Mgeni ameingia" : "Guest checked in"}</small></span><Check size={17} /></div>
            </div>
            <div className={styles.workflowCopy}>
              <p className={styles.sectionEyebrow}>{copy.workflowLabel}</p>
              <h2>{copy.workflowTitle}</h2>
              <p>{copy.workflowText}</p>
              <ul>{copy.workflowPoints.map((point) => <li key={point}><Check size={16} />{point}</li>)}</ul>
              <Link href="/templates" className={styles.textLink}>{copy.workflowCta}<ArrowRight size={17} /></Link>
            </div>
          </div>
        </section>

        <section className={styles.pricingSection} id="pricing">
          <div className={styles.pricingBox}>
            <div><p className={styles.sectionEyebrow}>{copy.pricingEyebrow}</p><h2>{copy.pricingTitle}</h2><p>{copy.pricingText}</p></div>
            <a href="mailto:info@apexkadi.co.tz?subject=ApexKadi%20pricing" className={styles.primaryButton}>{copy.pricingCta}<Mail size={17} /></a>
          </div>
        </section>

        <FaqSection copy={copy} />

      </main>

      <TemplatePreviewDialog template={previewTemplate} copy={copy} language={language} onClose={() => setPreviewTemplate(null)} />

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerCta}>
            <div><h2>{copy.footerCtaTitle}</h2><p>{copy.footerCtaText}</p></div>
            <Link href={registerHref} className={styles.footerCtaButton}>{copy.footerCta}</Link>
          </div>
        </div>
        <div className={styles.footerInner}>
          <div className={styles.footerTop}>
            <div className={styles.footerBrand}>
              <Link className={styles.brand} href="/" aria-label="ApexKadi home"><BrandLogo size={38} /><span>ApexKadi</span></Link>
              <p>{copy.footerDescription}</p>
            </div>
            <nav className={styles.footerColumn} aria-label={copy.footerExplore}><h2>{copy.footerExplore}</h2><Link href="/templates">{copy.nav.templates}</Link><Link href="/#how-it-works">{copy.nav.how}</Link><Link href="/#pricing">{copy.nav.pricing}</Link></nav>
            <nav className={styles.footerColumn} aria-label={copy.support}><h2>{copy.support}</h2><Link href="/support">{copy.supportCenter}</Link><a href="mailto:info@apexkadi.co.tz"><Mail size={15} />info@apexkadi.co.tz</a><a href="tel:+255749717702"><Smartphone size={15} />+255 749 717 702</a></nav>
            <nav className={styles.footerColumn} aria-label={copy.legal}><h2>{copy.legal}</h2><Link href="/privacy">{copy.privacy}</Link><Link href="/terms">{copy.terms}</Link></nav>
          </div>
          <div className={styles.footerBottom}><span>© {new Date().getFullYear()} ApexKadi. {copy.made}</span></div>
        </div>
      </footer>
      <BackToTop />
    </div>
  );
}
