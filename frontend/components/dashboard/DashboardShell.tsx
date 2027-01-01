"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CreditCard,
  HandCoins,
  Home,
  LayoutTemplate,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScanQrCode,
  Send,
  Settings,
  Sun,
  UserRound,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { PublicUser } from "../../utils/types";
import type { AppLanguage, AppTheme } from "@/lib/i18n";
import { BrandLogo } from "@/components/BrandLogo";
import type { View } from "./types";
import styles from "./DashboardShell.module.css";

export type DashboardLanguage = AppLanguage;
export type DashboardTheme = Exclude<AppTheme, "system">;

type NavigationItem = {
  view: View;
  label: string;
  labelSw: string;
  icon: LucideIcon;
};

type NavigationGroup = {
  label: string;
  labelSw: string;
  items: NavigationItem[];
};

const NAV_GROUPS: NavigationGroup[] = [
  {
    label: "Workspace",
    labelSw: "Eneo la kazi",
    items: [
      { view: "dashboard", label: "Overview", labelSw: "Muhtasari", icon: Home },
      { view: "events", label: "My Events", labelSw: "Matukio Yangu", icon: CalendarDays },
      { view: "create-event", label: "Create Event", labelSw: "Tengeneza Tukio", icon: Plus },
      { view: "templates", label: "Templates", labelSw: "Miundo ya Kadi", icon: LayoutTemplate },
    ],
  },
  {
    label: "Invitations",
    labelSw: "Mialiko",
    items: [
      { view: "cards", label: "Card Management", labelSw: "Usimamizi wa Kadi", icon: CreditCard },
      { view: "guests", label: "Guest List", labelSw: "Orodha ya Wageni", icon: UsersRound },
      { view: "send", label: "Send Invites", labelSw: "Tuma Mialiko", icon: Send },
      { view: "qr-verify", label: "QR Verification", labelSw: "Uhakiki wa QR", icon: ScanQrCode },
    ],
  },
  {
    label: "Finance",
    labelSw: "Fedha",
    items: [
      { view: "wallet", label: "Wallet", labelSw: "Mkoba", icon: Wallet },
      { view: "contributions", label: "Contributions", labelSw: "Michango", icon: HandCoins },
    ],
  },
  {
    label: "Account",
    labelSw: "Akaunti",
    items: [
      { view: "profile", label: "My Profile", labelSw: "Wasifu Wangu", icon: UserRound },
      { view: "settings", label: "Settings", labelSw: "Mipangilio", icon: Settings },
    ],
  },
];

const BOTTOM_NAV: NavigationItem[] = [
  { view: "dashboard", label: "Home", labelSw: "Mwanzo", icon: Home },
  { view: "events", label: "Events", labelSw: "Matukio", icon: CalendarDays },
  { view: "guests", label: "Guests", labelSw: "Wageni", icon: UsersRound },
  { view: "qr-verify", label: "Scan", labelSw: "Skani", icon: ScanQrCode },
  { view: "wallet", label: "Wallet", labelSw: "Mkoba", icon: Wallet },
];

const VIEW_LABELS: Record<View, { en: string; sw: string }> = {
  dashboard: { en: "Overview", sw: "Muhtasari" },
  events: { en: "My Events", sw: "Matukio Yangu" },
  cards: { en: "Card Management", sw: "Usimamizi wa Kadi" },
  "create-event": { en: "Create Event", sw: "Tengeneza Tukio" },
  templates: { en: "Templates", sw: "Miundo ya Kadi" },
  guests: { en: "Guest List", sw: "Orodha ya Wageni" },
  send: { en: "Send Invites", sw: "Tuma Mialiko" },
  "qr-verify": { en: "QR Verification", sw: "Uhakiki wa QR" },
  wallet: { en: "Wallet", sw: "Mkoba" },
  contributions: { en: "Contributions", sw: "Michango" },
  profile: { en: "My Profile", sw: "Wasifu Wangu" },
  settings: { en: "Settings", sw: "Mipangilio" },
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0][0]}${parts.at(-1)?.[0] ?? ""}` : parts[0]?.slice(0, 2) ?? "AK").toUpperCase();
}

function roleLabel(role: PublicUser["role"], language: DashboardLanguage) {
  if (role === "usher") return language === "sw" ? "Mkaribishaji" : "Usher";
  if (role === "super_admin") return language === "sw" ? "Msimamizi" : "Administrator";
  return language === "sw" ? "Mwenyeji wa tukio" : "Event host";
}

export function BottomNav({
  active,
  setView,
  language,
  role = "event_host",
}: {
  active: View;
  setView: (view: View) => void;
  language: DashboardLanguage;
  role?: PublicUser["role"];
}) {
  const items = role === "usher" ? BOTTOM_NAV.filter((item) => item.view === "qr-verify") : BOTTOM_NAV;

  return (
    <nav className={styles.bottomNav} aria-label={language === "sw" ? "Urambazaji wa simu" : "Mobile navigation"}>
      {items.map(({ view, label, labelSw, icon: ItemIcon }) => {
        const selected = active === view;
        return (
          <button
            key={view}
            type="button"
            onClick={() => setView(view)}
            className={`${styles.bottomNavItem} ${selected ? styles.bottomNavItemActive : ""}`}
            aria-current={selected ? "page" : undefined}
          >
            <ItemIcon size={19} strokeWidth={1.8} aria-hidden="true" />
            <span>{language === "sw" ? labelSw : label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function Sidebar({
  active,
  setView,
  user,
  language,
  collapsed = false,
  mobile = false,
  onNavigate,
}: {
  active: View;
  setView: (view: View) => void;
  user: PublicUser;
  language: DashboardLanguage;
  collapsed?: boolean;
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const groups = user.role === "usher"
    ? [{
        label: "Event access",
        labelSw: "Ufikiaji wa tukio",
        items: NAV_GROUPS[1].items.filter((item) => item.view === "qr-verify"),
      }, NAV_GROUPS[3]]
    : NAV_GROUPS;

  return (
    <aside className={`${styles.sidebar} ${collapsed && !mobile ? styles.sidebarCollapsed : ""} ${mobile ? styles.sidebarMobile : ""}`}>
      <Link href="/dashboard" className={styles.brand} aria-label="ApexKadi dashboard">
        <BrandLogo size={39} />
        <span className={styles.brandCopy}>
          <strong>Apex<span>Kadi</span></strong>
          <small>{language === "sw" ? "ENEO LA MATUKIO" : "EVENT WORKSPACE"}</small>
        </span>
      </Link>

      {user.role !== "usher" && (
        <button type="button" className={styles.createButton} onClick={() => { setView("create-event"); onNavigate?.(); }} title={collapsed ? (language === "sw" ? "Tengeneza tukio" : "Create event") : undefined}>
          <Plus size={18} strokeWidth={2.1} aria-hidden="true" />
          <span>{language === "sw" ? "Tengeneza tukio" : "Create event"}</span>
        </button>
      )}

      <nav className={styles.sideNav} aria-label={language === "sw" ? "Urambazaji mkuu" : "Main navigation"}>
        {groups.map((group) => (
          <div className={styles.navGroup} key={group.label}>
            <p className={styles.navGroupLabel}>{language === "sw" ? group.labelSw : group.label}</p>
            {group.items.map(({ view, label, labelSw, icon: ItemIcon }) => {
              const selected = active === view;
              const text = language === "sw" ? labelSw : label;
              return (
                <button
                  key={view}
                  type="button"
                  onClick={() => { setView(view); onNavigate?.(); }}
                  className={`${styles.navItem} ${selected ? styles.navItemActive : ""}`}
                  aria-current={selected ? "page" : undefined}
                  title={collapsed ? text : undefined}
                >
                  <ItemIcon size={18} strokeWidth={1.8} aria-hidden="true" />
                  <span>{text}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className={styles.sidebarFooter}>
        <Link href="/support" className={styles.helpLink} title={collapsed ? (language === "sw" ? "Msaada" : "Help & support") : undefined}>
          <CircleHelp size={18} strokeWidth={1.8} aria-hidden="true" />
          <span>{language === "sw" ? "Msaada" : "Help & support"}</span>
        </Link>
        <button type="button" className={styles.sidebarUser} onClick={() => { setView("profile"); onNavigate?.(); }} title={collapsed ? user.full_name : undefined}>
          <span className={styles.avatar}>{initials(user.full_name)}</span>
          <span className={styles.sidebarUserCopy}>
            <strong>{user.full_name || (language === "sw" ? "Mtumiaji" : "User")}</strong>
            <small>{roleLabel(user.role, language)}</small>
          </span>
        </button>
      </div>
    </aside>
  );
}

export function Header({
  view,
  user,
  language,
  theme,
  onLanguageChange,
  onThemeChange,
  onOpenMenu,
  collapsed = false,
  onToggleSidebar,
  onNavigate,
}: {
  view: View;
  user: PublicUser;
  language: DashboardLanguage;
  theme: DashboardTheme;
  onLanguageChange: (language: DashboardLanguage) => void;
  onThemeChange: (theme: DashboardTheme) => void;
  onOpenMenu?: () => void;
  collapsed?: boolean;
  onToggleSidebar?: () => void;
  onNavigate: (view: View) => void;
}) {
  const router = useRouter();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const pageLabel = language === "sw" ? VIEW_LABELS[view].sw : VIEW_LABELS[view].en;

  useEffect(() => {
    if (!profileOpen) return;
    const close = (event: MouseEvent) => {
      if (!profileRef.current?.contains(event.target as Node)) setProfileOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileOpen]);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/auth");
    router.refresh();
  };

  return (
    <header className={styles.topbar}>
      <div className={styles.breadcrumb}>
        {onOpenMenu && (
          <button type="button" onClick={onOpenMenu} className={styles.headerIconButton} aria-label={language === "sw" ? "Fungua urambazaji" : "Open navigation"}>
            <Menu size={19} aria-hidden="true" />
          </button>
        )}
        {onToggleSidebar && (
          <button type="button" onClick={onToggleSidebar} className={`${styles.headerIconButton} ${styles.collapseButton}`} aria-label={collapsed ? (language === "sw" ? "Panua menyu" : "Expand sidebar") : (language === "sw" ? "Funga menyu" : "Collapse sidebar")}>
            {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
          </button>
        )}
        <span className={styles.breadcrumbRoot}>{language === "sw" ? "Eneo la kazi" : "Workspace"}</span>
        <ChevronRight size={15} className={styles.breadcrumbChevron} aria-hidden="true" />
        <strong aria-current="page">{pageLabel}</strong>
      </div>

      <div className={styles.headerActions}>
        <div className={styles.languageSwitch} role="group" aria-label={language === "sw" ? "Lugha" : "Language"}>
          {(["en", "sw"] as const).map((item) => (
            <button key={item} type="button" onClick={() => onLanguageChange(item)} aria-pressed={language === item} className={language === item ? styles.languageActive : ""}>
              {item.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}
          className={styles.headerIconButton}
          aria-label={theme === "dark" ? (language === "sw" ? "Washa mandhari angavu" : "Switch to light mode") : (language === "sw" ? "Washa mandhari ya giza" : "Switch to dark mode")}
        >
          {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
        <span className={styles.headerDivider} aria-hidden="true" />
        <div className={styles.profileWrap} ref={profileRef}>
          <button type="button" className={styles.profileTrigger} onClick={() => setProfileOpen((open) => !open)} aria-haspopup="menu" aria-expanded={profileOpen}>
            <span className={styles.avatar}>{initials(user.full_name)}</span>
            <span className={styles.profileName}>{user.full_name || (language === "sw" ? "Mtumiaji" : "User")}</span>
            <ChevronDown size={15} aria-hidden="true" />
          </button>
          {profileOpen && (
            <div className={styles.profileMenu} role="menu">
              <div className={styles.profileMenuUser}>
                <strong>{user.full_name || (language === "sw" ? "Mtumiaji" : "User")}</strong>
                <span>{user.email}</span>
                <small>{roleLabel(user.role, language)}</small>
              </div>
              <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); onNavigate("profile"); }}>
                <UserRound size={16} aria-hidden="true" />{language === "sw" ? "Wasifu Wangu" : "My Profile"}
              </button>
              <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); onNavigate("settings"); }}>
                <Settings size={16} aria-hidden="true" />{language === "sw" ? "Mipangilio" : "Settings"}
              </button>
              <button type="button" role="menuitem" className={styles.logoutButton} onClick={logout}>
                <LogOut size={16} aria-hidden="true" />{language === "sw" ? "Ondoka" : "Sign out"}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
