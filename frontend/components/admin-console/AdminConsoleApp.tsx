"use client";

import {
  Activity, BarChart3, Bell, CalendarDays, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleDollarSign, ClipboardList, CreditCard, Database, Download,
  HandCoins, LayoutDashboard, LayoutTemplate, LifeBuoy, LogOut, Menu, Moon, RefreshCw,
  Search, Settings2, ShieldCheck, Sun, UserRoundPlus, UsersRound, WalletCards, LockKeyhole, X,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { BrandLogo } from "@/components/BrandLogo";
import type { PublicUser } from "@/utils/types";
import styles from "./AdminConsoleApp.module.css";

export type AdminView =
  | "overview" | "users" | "events" | "templates" | "invitations" | "payments" | "wallets"
  | "contributions" | "pricing" | "analytics" | "support" | "notifications" | "security"
  | "audit-logs" | "system-health" | "settings";

type NavItem = { id: AdminView; en: string; sw: string; icon: LucideIcon };
type NavGroup = { en: string; sw: string; items: NavItem[] };
type RecordValue = string | number | boolean | null | undefined | Record<string, unknown>[];
type AdminRecord = Record<string, RecordValue>;
type PageData = { count: number; page: number; page_size: number; total_pages: number; results: AdminRecord[] };
type AdminData = PageData & Record<string, unknown>;

const groups: NavGroup[] = [
  { en: "Platform", sw: "Jukwaa", items: [
    { id: "overview", en: "Overview", sw: "Muhtasari", icon: LayoutDashboard },
    { id: "users", en: "Users", sw: "Watumiaji", icon: UsersRound },
    { id: "events", en: "Events", sw: "Matukio", icon: CalendarDays },
    { id: "templates", en: "Templates", sw: "Miundo ya kadi", icon: LayoutTemplate },
    { id: "invitations", en: "Invitations", sw: "Mialiko", icon: Bell },
  ] },
  { en: "Finance", sw: "Fedha", items: [
    { id: "payments", en: "Wallet transactions", sw: "Miamala ya wallet", icon: CreditCard },
    { id: "wallets", en: "Wallets", sw: "Wallets", icon: WalletCards },
    { id: "contributions", en: "Contributions", sw: "Michango", icon: HandCoins },
    { id: "pricing", en: "Pricing & plans", sw: "Bei na mipango", icon: CircleDollarSign },
  ] },
  { en: "Operations", sw: "Uendeshaji", items: [
    { id: "analytics", en: "Analytics", sw: "Takwimu", icon: BarChart3 },
    { id: "support", en: "Support tickets", sw: "Tiketi za msaada", icon: LifeBuoy },
    { id: "notifications", en: "Delivery logs", sw: "Kumbukumbu za utumaji", icon: Bell },
  ] },
  { en: "System", sw: "Mfumo", items: [
    { id: "security", en: "Security & roles", sw: "Usalama na majukumu", icon: ShieldCheck },
    { id: "audit-logs", en: "Audit logs", sw: "Kumbukumbu za ukaguzi", icon: ClipboardList },
    { id: "system-health", en: "System health", sw: "Hali ya mfumo", icon: Activity },
    { id: "settings", en: "Settings", sw: "Mipangilio", icon: Settings2 },
  ] },
];

const resourceFor: Partial<Record<AdminView, string>> = {
  overview: "overview", users: "users", events: "events", templates: "templates", invitations: "invitations",
  payments: "payments", wallets: "wallets", contributions: "contributions", analytics: "analytics",
  notifications: "notifications", security: "security", "audit-logs": "audit-logs", "system-health": "system-health",
};

const copy = {
  en: {
    console: "Admin Console", overview: "Platform overview", subtitle: "A live view of records and operations currently available in ApexKadi.",
    dashboard: "Dashboard", search: "Search records", searchUsers: "Search users...", filter: "Status", all: "All statuses", allUsers: "All", role: "Role", verification: "Verification", allRoles: "All roles", refresh: "Refresh", loading: "Loading platform data…",
    loadError: "We couldn’t load this data.", tryAgain: "Try again", noRecords: "No records found", noRecordsHint: "Try a different search or filter.",
    showing: "Showing", of: "of", records: "records", previous: "Previous", next: "Next", details: "Record details", close: "Close details",
    active: "Active users", verified: "Verified users", activeEvents: "Active events", cards: "Generated invitations", sent: "Current sent deliveries",
    failed: "Current failed deliveries", responses: "RSVP responses", checkins: "Guest check-ins", completedTx: "Completed wallet transactions",
    recent: "Recent administrative activity", auditLink: "Open audit logs", emptyActivity: "No audit activity has been recorded.",
    statusAction: "Update account access", reason: "Administrative reason", reasonHint: "Use at least 10 characters. The reason is stored in the audit log.", suspend: "Suspend account", reactivate: "Reactivate account", apply: "Apply change", saving: "Saving…", confirm: "Confirm action", cancel: "Cancel", confirmSuspend: "Confirm that you want to suspend this account.", confirmReactivate: "Confirm that you want to reactivate this account.", selfActionDisabled: "You can’t suspend your own account.",
    pending: "Pending", completed: "Completed", failedStatus: "Failed", draft: "Draft", activeStatus: "Active", suspended: "Suspended",
    verifiedStatus: "Verified", unverified: "Unverified", unknown: "Unknown", operational: "Operational", unavailable: "Unavailable",
    unsupported: "This area is not connected to a production backend feature yet.", supportGap: "There is no support-ticket model or service in the current backend.",
    pricingGap: "There is no subscription or plan-pricing model in the current backend.", settingsGap: "There is no administrative configuration store in the current backend.",
    supportTitle: "Support tickets", pricingTitle: "Pricing & plans", settingsTitle: "Settings", noFake: "This module is shown as unavailable instead of displaying sample records.",
    mfa: "MFA protected", lang: "SW", logout: "Sign out", collapse: "Collapse sidebar", expand: "Expand sidebar", openMenu: "Open navigation", closeMenu: "Close navigation",
    allTime: "All-time totals from current records", ledgerNote: "Ledger volume is not platform revenue.", contributionsNote: "Event contributions are customer funds, not ApexKadi revenue.", userDetails: "Details",
    admin: "Platform administrator", searchModules: "Search modules", searchModulesHint: "Find an administration section…", openDeliveryLogs: "Open delivery logs",
    last7Days: "Last 7 days", last30Days: "Last 30 days", last90Days: "Last 90 days", exportOverview: "Export overview", exportCsv: "Export CSV",
    growthTitle: "User growth", growthDescription: "Registrations over the selected period", currentPeriod: "Current period", previousPeriod: "Previous period",
    deliveryTitle: "Invitation channels", deliveryDescription: "Delivery records by channel in the selected period", noDeliveries: "No delivery records in this period.", sentLabel: "Sent deliveries", failedLabel: "Failed deliveries",
    recentTransactions: "Recent wallet transactions", recentTransactionsHint: "Latest entries from the existing wallet ledger", noTransactions: "No wallet transactions have been recorded.",
    noTrend: "No registration trend is available for this period.",
    pageDescriptions: {
      users: "Manage registered accounts, verification and platform access.", events: "Inspect customer events, guest counts and event activity.",
      templates: "Review the existing invitation template records.", invitations: "Monitor generated invitations and their current delivery state.",
      payments: "Read-only wallet transaction ledger. Provider payment reconciliation is not available here.", wallets: "Balances calculated from completed wallet ledger entries.",
      contributions: "Review event contribution records separately from platform revenue.", analytics: "Aggregations calculated from existing user, event, invitation, RSVP and check-in records.",
      notifications: "Existing provider delivery logs, with recipient contact information masked.", security: "Existing role and MFA state. Role changes are not exposed in this console.",
      "audit-logs": "Read-only administrative and platform audit entries.", "system-health": "Safe local checks and explicit unknown states for unintegrated providers.",
    } as Record<string, string>,
  },
  sw: {
    console: "Dashibodi ya Msimamizi", overview: "Muhtasari wa jukwaa", subtitle: "Mwonekano wa moja kwa moja wa taarifa na shughuli zilizopo sasa ApexKadi.",
    dashboard: "Dashibodi", search: "Tafuta rekodi", searchUsers: "Tafuta watumiaji...", filter: "Hali", all: "Hali zote", allUsers: "Zote", role: "Jukumu", verification: "Uthibitishaji", allRoles: "Majukumu yote", refresh: "Sasisha", loading: "Inapakia taarifa za jukwaa…",
    loadError: "Taarifa hazikuweza kupakiwa.", tryAgain: "Jaribu tena", noRecords: "Hakuna rekodi", noRecordsHint: "Jaribu utafutaji au kichujio kingine.",
    showing: "Inaonyesha", of: "kati ya", records: "rekodi", previous: "Nyuma", next: "Mbele", details: "Maelezo ya rekodi", close: "Funga maelezo",
    active: "Watumiaji hai", verified: "Watumiaji waliothibitishwa", activeEvents: "Matukio hai", cards: "Mialiko iliyotengenezwa", sent: "Mialiko iliyotumwa sasa",
    failed: "Mialiko iliyoshindwa sasa", responses: "Majibu ya RSVP", checkins: "Wageni walioingia", completedTx: "Miamala ya wallet iliyokamilika",
    recent: "Shughuli za hivi karibuni za usimamizi", auditLink: "Fungua kumbukumbu", emptyActivity: "Hakuna shughuli ya ukaguzi iliyorekodiwa.",
    statusAction: "Badili ufikiaji wa akaunti", reason: "Sababu ya kiutawala", reasonHint: "Andika angalau herufi 10. Sababu itahifadhiwa kwenye kumbukumbu ya ukaguzi.", suspend: "Simamisha akaunti", reactivate: "Washa akaunti tena", apply: "Tekeleza mabadiliko", saving: "Inahifadhi…", confirm: "Thibitisha hatua", cancel: "Ghairi", confirmSuspend: "Thibitisha kuwa unataka kusimamisha akaunti hii.", confirmReactivate: "Thibitisha kuwa unataka kuwasha akaunti hii tena.", selfActionDisabled: "Huwezi kusimamisha akaunti yako mwenyewe.",
    pending: "Inasubiri", completed: "Imekamilika", failedStatus: "Imeshindwa", draft: "Rasimu", activeStatus: "Hai", suspended: "Imesimamishwa",
    verifiedStatus: "Imethibitishwa", unverified: "Haijathibitishwa", unknown: "Haijulikani", operational: "Inafanya kazi", unavailable: "Haipatikani",
    unsupported: "Sehemu hii bado haijaunganishwa na huduma ya uzalishaji ya backend.", supportGap: "Backend ya sasa haina modeli au huduma ya tiketi za msaada.",
    pricingGap: "Backend ya sasa haina modeli ya usajili au mipango ya bei.", settingsGap: "Backend ya sasa haina hifadhi ya mipangilio ya usimamizi.",
    supportTitle: "Tiketi za msaada", pricingTitle: "Bei na mipango", settingsTitle: "Mipangilio", noFake: "Sehemu hii inaonyeshwa kuwa haipatikani badala ya kuonyesha taarifa za mfano.",
    mfa: "Imelindwa na MFA", admin: "Msimamizi wa jukwaa", lang: "EN", logout: "Toka", collapse: "Funga menyu ya pembeni", expand: "Panua menyu ya pembeni", openMenu: "Fungua urambazaji", closeMenu: "Funga urambazaji",
    searchModules: "Tafuta sehemu", searchModulesHint: "Tafuta sehemu ya usimamizi…", openDeliveryLogs: "Fungua kumbukumbu za utumaji",
    last7Days: "Siku 7 zilizopita", last30Days: "Siku 30 zilizopita", last90Days: "Siku 90 zilizopita", exportOverview: "Hamisha muhtasari", exportCsv: "Hamisha CSV",
    growthTitle: "Ukuaji wa watumiaji", growthDescription: "Usajili katika kipindi kilichochaguliwa", currentPeriod: "Kipindi cha sasa", previousPeriod: "Kipindi kilichotangulia",
    deliveryTitle: "Njia za mialiko", deliveryDescription: "Rekodi za utumaji kwa njia katika kipindi kilichochaguliwa", noDeliveries: "Hakuna rekodi za utumaji katika kipindi hiki.", sentLabel: "Mialiko iliyotumwa", failedLabel: "Mialiko iliyoshindwa",
    recentTransactions: "Miamala ya wallet ya hivi karibuni", recentTransactionsHint: "Rekodi za mwisho kutoka kwenye ledger ya wallet", noTransactions: "Hakuna miamala ya wallet iliyorekodiwa.",
    noTrend: "Hakuna mwelekeo wa usajili kwa kipindi hiki.",
    allTime: "Jumla ya rekodi zilizopo", ledgerNote: "Kiasi cha ledger si mapato ya jukwaa.", contributionsNote: "Michango ni fedha za wateja kwa tukio, si mapato ya ApexKadi.", userDetails: "Maelezo",
    pageDescriptions: {
      users: "Simamia akaunti zilizosajiliwa, uthibitishaji na ruhusa za jukwaa.", events: "Kagua matukio ya wateja, idadi ya wageni na shughuli.",
      templates: "Kagua rekodi zilizopo za miundo ya mialiko.", invitations: "Fuatilia mialiko iliyotengenezwa na hali ya utumaji.",
      payments: "Ledger ya miamala ya wallet ya kusoma pekee. Ulinganishaji wa malipo ya mtoa huduma haupatikani hapa.", wallets: "Salio linalokokotolewa kutoka miamala ya wallet iliyokamilika.",
      contributions: "Kagua michango ya matukio tofauti na mapato ya jukwaa.", analytics: "Jumla iliyokokotolewa kutoka rekodi zilizopo za watumiaji, matukio, mialiko, RSVP na check-in.",
      notifications: "Kumbukumbu za utumaji zilizopo, namba za wapokeaji zimefichwa.", security: "Hali ya majukumu na MFA. Mabadiliko ya majukumu hayapo kwenye dashibodi hii.",
      "audit-logs": "Kumbukumbu za ukaguzi za jukwaa za kusoma pekee.", "system-health": "Ukaguzi salama wa ndani na hali zisizojulikana kwa watoa huduma wasio na muunganisho.",
    } as Record<string, string>,
  },
};

const columns: Partial<Record<AdminView, Array<{ key: string; label: string; primary?: boolean }>>> = {
  users: [{ key: "name", label: "User", primary: true }, { key: "role", label: "Role" }, { key: "event_count", label: "Events" }, { key: "joined_at", label: "Joined" }, { key: "status", label: "Status" }],
  events: [{ key: "title", label: "Event", primary: true }, { key: "owner", label: "Owner" }, { key: "category", label: "Category" }, { key: "event_date", label: "Event date" }, { key: "guest_count", label: "Guests" }, { key: "invitation_count", label: "Cards" }, { key: "status", label: "Status" }],
  templates: [{ key: "name", label: "Template", primary: true }, { key: "category", label: "Category" }, { key: "style", label: "Style" }, { key: "owner", label: "Owner" }, { key: "premium", label: "Premium" }, { key: "has_preview", label: "Preview" }, { key: "created_at", label: "Created" }],
  invitations: [{ key: "code", label: "Invitation", primary: true }, { key: "guest", label: "Guest" }, { key: "event", label: "Event" }, { key: "channel", label: "Channel" }, { key: "status", label: "Status" }, { key: "created_at", label: "Created" }],
  payments: [{ key: "reference", label: "Reference", primary: true }, { key: "owner", label: "Customer" }, { key: "direction", label: "Type" }, { key: "amount", label: "Amount" }, { key: "provider", label: "Provider" }, { key: "status", label: "Status" }, { key: "created_at", label: "Date" }],
  wallets: [{ key: "owner", label: "Customer", primary: true }, { key: "credits", label: "Credits" }, { key: "debits", label: "Debits" }, { key: "balance", label: "Balance" }, { key: "completed_transactions", label: "Transactions" }],
  contributions: [{ key: "reference", label: "Reference", primary: true }, { key: "event", label: "Event" }, { key: "guest", label: "Guest" }, { key: "amount", label: "Amount" }, { key: "type", label: "Type" }, { key: "status", label: "Status" }, { key: "received_at", label: "Received" }],
  notifications: [{ key: "event", label: "Event", primary: true }, { key: "guest", label: "Guest" }, { key: "recipient", label: "Recipient" }, { key: "channel", label: "Channel" }, { key: "status", label: "Status" }, { key: "created_at", label: "Created" }],
  "audit-logs": [{ key: "action", label: "Action", primary: true }, { key: "actor", label: "Actor" }, { key: "entity_type", label: "Resource" }, { key: "entity_id", label: "Record ID" }, { key: "severity", label: "Severity" }, { key: "created_at", label: "Time" }],
};

const swFieldLabels: Record<string, string> = {
  name: "Mtumiaji", email: "Barua pepe", role: "Jukumu", event_count: "Matukio", verified: "Uthibitishaji", active: "Hali", joined_at: "Alijiunga",
  title: "Tukio", owner: "Mwenye tukio", category: "Aina", event_date: "Tarehe ya tukio", guest_count: "Wageni", invitation_count: "Kadi",
  code: "Mwaliko", guest: "Mgeni", channel: "Njia", created_at: "Tarehe ya kuunda", reference: "Rejea", direction: "Mwelekeo", amount: "Kiasi",
  provider: "Mtoa huduma", status: "Hali", credits: "Salio lililoingia", debits: "Salio lililotoka", balance: "Salio", completed_transactions: "Miamala iliyokamilika",
  type: "Aina", received_at: "Tarehe ya kupokea", recipient: "Mpokeaji", action: "Kitendo", actor: "Mtendaji", entity_type: "Aina ya rekodi",
  entity_id: "Kitambulisho cha rekodi", severity: "Uzito", style: "Mtindo", premium: "Premium", has_preview: "Muonekano",
};
const swValues: Record<string, Record<string, string>> = {
  role: { super_admin: "Msimamizi mkuu", event_host: "Mwenyeji wa tukio", usher: "Mkaribishaji" },
  status: { active: "Hai", suspended: "Imesimamishwa", verified: "Imethibitishwa", draft: "Rasimu", completed: "Imekamilika", expired: "Muda umeisha", pending: "Inasubiri", sent: "Imetumwa", delivered: "Imefika", failed: "Imeshindwa", received: "Imepokelewa", successful: "Imefaulu", operational: "Inafanya kazi", unavailable: "Haipatikani", unknown: "Haijulikani" },
  severity: { info: "Taarifa", warning: "Tahadhari", error: "Hitilafu" },
  direction: { credit: "Imeingia", debit: "Imetoka" },
};

function asRecord(value: unknown): AdminRecord { return value && typeof value === "object" ? value as AdminRecord : {}; }
function textValue(value: RecordValue): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return `${value.length} records`;
  if (typeof value === "object") return "—";
  return String(value);
}
function formatDate(value: RecordValue, locale: string, includeTime = typeof value === "string" && value.includes("T")) {
  if (typeof value !== "string") return textValue(value);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", ...(includeTime ? { timeStyle: "short" as const } : {}) }).format(date);
}
function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "AK"; }
function humanize(key: string) { return key.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function fieldLabel(key: string, english: string, sw: boolean) { return sw ? (swFieldLabels[key] || english) : english; }
function isListView(view: AdminView) { return Boolean(columns[view]); }
function filterOptions(view: AdminView, sw: boolean) {
  if (view === "users") return [["verified", sw ? "Imethibitishwa" : "Verified"], ["pending", sw ? "Inasubiri" : "Pending"], ["suspended", sw ? "Imesimamishwa" : "Suspended"]];
  if (view === "events") return [["draft", sw ? "Rasimu" : "Draft"], ["active", sw ? "Hai" : "Active"], ["completed", sw ? "Imekamilika" : "Completed"], ["expired", sw ? "Imeisha" : "Expired"]];
  if (["invitations", "payments", "contributions", "notifications"].includes(view)) return [["draft", sw ? "Rasimu" : "Draft"], ["pending", sw ? "Inasubiri" : "Pending"], ["sent", sw ? "Imetumwa" : "Sent"], ["completed", sw ? "Imekamilika" : "Completed"], ["delivered", sw ? "Imefika" : "Delivered"], ["failed", sw ? "Imeshindwa" : "Failed"], ["received", sw ? "Imepokelewa" : "Received"]];
  if (view === "audit-logs") return [["info", "Info"], ["warning", sw ? "Tahadhari" : "Warning"], ["error", sw ? "Hitilafu" : "Error"]];
  return [];
}

function statusClass(value: string) {
  const normalized = value.toLowerCase();
  if (["active", "verified", "sent", "delivered", "completed", "received", "operational", "true", "yes"].includes(normalized)) return styles.statusGood;
  if (["failed", "suspended", "unavailable", "error", "false", "no"].includes(normalized)) return styles.statusBad;
  if (["pending", "draft", "unknown", "warning", "degraded"].includes(normalized)) return styles.statusWarn;
  return styles.statusNeutral;
}

function valueLabel(key: string, value: RecordValue, sw: boolean, locale: string) {
  const raw = textValue(value);
  if (key === "joined_at") return formatDate(value, locale, false);
  if (key.endsWith("_at") || key === "event_date") return formatDate(value, locale);
  if (sw && swValues[key]?.[raw.toLowerCase()]) return swValues[key][raw.toLowerCase()];
  if (key === "role") return ({ super_admin: sw ? "Msimamizi mkuu" : "Super Admin", event_host: sw ? "Mwenyeji wa tukio" : "Event Host", usher: sw ? "Mkaribishaji" : "Usher" } as Record<string, string>)[raw] || raw;
  if (key === "active" && typeof value === "boolean") return value ? (sw ? "Hai" : "Active") : (sw ? "Imesimamishwa" : "Suspended");
  if (key === "verified" && typeof value === "boolean") return value ? (sw ? "Imethibitishwa" : "Verified") : (sw ? "Haijathibitishwa" : "Unverified");
  if (["mfa_enabled", "premium", "has_preview"].includes(key) && typeof value === "boolean") return value ? (sw ? "Ndiyo" : "Yes") : (sw ? "Hapana" : "No");
  if (key === "category") return raw.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  if (key === "direction") return raw === "credit" ? (sw ? "Imeingia" : "Credit") : raw === "debit" ? (sw ? "Imetoka" : "Debit") : raw;
  if (key === "status" || key === "severity") return raw.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  return raw;
}

function StatsCard({ icon: Icon, label, value, note, dark = false }: { icon: LucideIcon; label: string; value: string | number; note: string; dark?: boolean }) {
  return <article className={`${styles.statCard} ${dark ? styles.statCardDark : ""}`}><div className={styles.statTop}><span>{label}</span><span className={styles.statIcon}><Icon size={17} aria-hidden="true" /></span></div><strong className={styles.statValue}>{value}</strong><small>{note}</small></article>;
}

function numberLabel(value: unknown, locale: string) {
  return new Intl.NumberFormat(locale).format(Number(value || 0));
}

function moneyLabel(value: unknown, locale: string) {
  return `TZS ${new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(value || 0))}`;
}

function SummaryCards({ view, data, sw }: { view: AdminView; data: AdminData | null; sw: boolean }) {
  const summary = asRecord(data?.summary);
  const locale = sw ? "sw-TZ" : "en-TZ";
  const definitions: Partial<Record<AdminView, Array<[LucideIcon, string, string, string, boolean?]>>> = {
    users: [[UsersRound, sw ? "Akaunti" : "Registered users", "total", sw ? "Akaunti zote" : "All registered accounts"], [ShieldCheck, sw ? "Zilizothibitishwa" : "Verified users", "verified", sw ? "Barua pepe au simu" : "Email or phone verified"], [UserRoundPlus, sw ? "Wapya mwezi huu" : "New this month", "new_this_month", sw ? "Usajili wa mwezi huu" : "Registrations this month"], [LockKeyhole, sw ? "Zimesimamishwa" : "Suspended", "suspended", sw ? "Ufikiaji umefungwa" : "Access is restricted"]],
    events: [[CalendarDays, sw ? "Matukio yote" : "Total events", "total", sw ? "Rekodi za matukio" : "All event records"], [Check, sw ? "Hai" : "Active", "active", sw ? "Matukio yanayoendelea" : "Currently active"], [CalendarDays, sw ? "Yajayo" : "Upcoming", "upcoming", sw ? "Tarehe zijazo" : "Future event dates"], [Check, sw ? "Yaliyokamilika" : "Completed", "completed", sw ? "Hali iliyokamilika" : "Completed status"]],
    templates: [[LayoutTemplate, sw ? "Miundo yote" : "All templates", "total", sw ? "Rekodi za miundo" : "All template records"], [CircleDollarSign, "Premium", "premium", sw ? "Miundo ya premium" : "Premium templates"], [LayoutDashboard, sw ? "Maalum" : "Custom", "custom", sw ? "Iliyoundwa kwa wateja" : "Customer created"], [Check, sw ? "Zenye preview" : "With preview", "previews", sw ? "Picha zilizohifadhiwa" : "Saved preview images"]],
    invitations: [[Bell, sw ? "Mialiko" : "Invitations", "total", sw ? "Mialiko iliyopo" : "Existing invitation records"], [Check, sw ? "Zimetumwa" : "Sent deliveries", "sent", sw ? "Hali ya utumaji" : "Delivery state records"], [Activity, sw ? "Zimeshindwa" : "Failed deliveries", "failed", sw ? "Hali ya utumaji" : "Delivery state records"], [ClipboardList, sw ? "Rasimu" : "Draft deliveries", "draft", sw ? "Bado hazijatumwa" : "Not yet dispatched"]],
    payments: [[CreditCard, sw ? "Miamala" : "Ledger entries", "total", sw ? "Miamala ya wallet" : "Wallet ledger records"], [Check, sw ? "Imekamilika" : "Completed", "completed", sw ? "Hali ya ledger" : "Ledger status"], [Activity, sw ? "Inasubiri" : "Pending", "pending", sw ? "Hali ya ledger" : "Ledger status"], [CircleDollarSign, sw ? "Kiasi kilichokamilika" : "Completed ledger volume", "completed_amount", sw ? "Si mapato ya jukwaa" : "Not platform revenue", true]],
    wallets: [[WalletCards, sw ? "Wallet hai" : "Wallet owners", "total", sw ? "Wenye miamala iliyokamilika" : "With completed ledger entries"], [CircleDollarSign, sw ? "Salio lililoingia" : "Credits", "credits", sw ? "Miamala iliyokamilika" : "Completed transactions"], [CreditCard, sw ? "Salio lililotoka" : "Debits", "debits", sw ? "Miamala iliyokamilika" : "Completed transactions"], [WalletCards, sw ? "Salio halisi" : "Net ledger balance", "balance", sw ? "Si fedha za kampuni" : "Not company funds", true]],
    contributions: [[HandCoins, sw ? "Michango" : "Contributions", "total", sw ? "Rekodi zote" : "All records"], [Check, sw ? "Imepokelewa" : "Received", "received", sw ? "Hali ya mchango" : "Contribution status"], [Activity, sw ? "Inasubiri" : "Pending", "pending", sw ? "Hali ya mchango" : "Contribution status"], [CircleDollarSign, sw ? "Kiasi kilichopokelewa" : "Amount received", "received_amount", sw ? "Fedha za matukio" : "Event funds", true]],
    notifications: [[Bell, sw ? "Rekodi" : "Delivery records", "total", sw ? "Kumbukumbu zilizopo" : "Existing delivery logs"], [Check, sw ? "Zimefanikiwa" : "Sent", "sent", sw ? "Hali za utumaji" : "Delivery states"], [Activity, sw ? "Zimeshindwa" : "Failed", "failed", sw ? "Hali za utumaji" : "Delivery states"], [LayoutDashboard, sw ? "Njia" : "Channels", "channels", sw ? "Njia zilizotumika" : "Channels in use"]],
    "audit-logs": [[ClipboardList, sw ? "Rekodi" : "Audit entries", "total", sw ? "Rekodi zote" : "All recorded activity"], [CalendarDays, sw ? "Leo" : "Today", "today", sw ? "Rekodi za leo" : "Entries recorded today"], [Activity, sw ? "Tahadhari" : "Warnings", "warnings", sw ? "Kumbukumbu za tahadhari" : "Warning severity"], [X, sw ? "Hitilafu" : "Errors", "errors", sw ? "Kumbukumbu za hitilafu" : "Error severity"]],
  };
  const cards = definitions[view];
  if (!cards || !data) return null;
  return <div className={`${styles.statsGrid} ${styles.listStatsGrid}`}>{cards.map(([Icon, label, key, note, dark]) => {
    const raw = summary[key];
    const isMoney = ["completed_amount", "credits", "debits", "balance", "received_amount"].includes(key);
    return <StatsCard key={key} icon={Icon} label={label} value={isMoney ? moneyLabel(raw, locale) : numberLabel(raw, locale)} note={note} dark={dark} />;
  })}</div>;
}

function downloadCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => key !== "preview_image" && key !== "deliveries")))];
  const safe = (value: unknown) => {
    let raw = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    if (/^[=+\-@\t\r]/.test(raw)) raw = `'${raw}`;
    return `"${raw.replaceAll('"', '""')}"`;
  };
  const csv = [keys.map(safe).join(","), ...rows.map((row) => keys.map((key) => safe(row[key])).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

function validCssColor(value: unknown, fallback: string) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

export default function AdminConsoleApp({ user, initialView }: { user: PublicUser; initialView: AdminView }) {
  const router = useRouter();
  const { language, setLanguage, resolvedTheme, setTheme } = useAppPreferences();
  const sw = language === "sw";
  const locale = sw ? "sw-TZ" : "en-TZ";
  const t = copy[sw ? "sw" : "en"];
  const [view, setView] = useState<AdminView>(initialView);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [periodDays, setPeriodDays] = useState("30");
  const [overviewResult, setOverviewResult] = useState<{ periodDays: number; refreshKey: number; analytics: AdminData | null; health: AdminData | null; error: string } | null>(null);
  const [overviewRefreshKey, setOverviewRefreshKey] = useState(0);
  const [moduleSearchOpen, setModuleSearchOpen] = useState(false);
  const [moduleSearch, setModuleSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AdminRecord | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionConfirm, setActionConfirm] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const drawerCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  useEffect(() => {
    if (!moduleSearchOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setModuleSearchOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moduleSearchOpen]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setProfileMenuOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!selected) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setSelected(null); };
    window.addEventListener("keydown", onKeyDown);
    window.setTimeout(() => drawerCloseRef.current?.focus(), 0);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [selected]);

  useEffect(() => {
    const resource = resourceFor[view];
    if (!resource) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (isListView(view)) {
      params.set("page", String(page));
      params.set("page_size", view === "templates" ? "6" : "20");
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (status) params.set("status", status);
      if (view === "templates" && categoryFilter) params.set("category", categoryFilter);
    }
    if (view === "analytics") params.set("period_days", periodDays);
    const query = params.toString();
    fetch(`/api/admin-console/${resource}/${query ? `?${query}` : ""}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(String(payload.detail || payload.error || t.loadError));
        setData(payload as AdminData);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : t.loadError);
        setData(null);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [view, debouncedSearch, status, categoryFilter, page, periodDays, t.loadError]);

  useEffect(() => {
    if (view !== "overview") return;
    const analyticsController = new AbortController();
    const healthController = new AbortController();
    const read = async (resource: string, signal: AbortSignal) => {
      const query = resource === "analytics" ? `?period_days=${periodDays}` : "";
      const response = await fetch(`/api/admin-console/${resource}/${query}`, { cache: "no-store", signal });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(payload.detail || t.loadError));
      return payload as AdminData;
    };
    Promise.allSettled([read("analytics", analyticsController.signal), read("system-health", healthController.signal)]).then(([analyticsResult, healthResult]) => {
      if (analyticsController.signal.aborted && healthController.signal.aborted) return;
      setOverviewResult({
        periodDays: Number(periodDays),
        refreshKey: overviewRefreshKey,
        analytics: analyticsResult.status === "fulfilled" ? analyticsResult.value : null,
        health: healthResult.status === "fulfilled" ? healthResult.value : null,
        error: analyticsResult.status === "rejected" || healthResult.status === "rejected" ? t.loadError : "",
      });
    });
    return () => { analyticsController.abort(); healthController.abort(); };
  }, [view, periodDays, overviewRefreshKey, t.loadError]);

  const activeItem = useMemo(() => groups.flatMap((group) => group.items).find((item) => item.id === view)!, [view]);
  const overviewResultCurrent = overviewResult?.periodDays === Number(periodDays) && overviewResult.refreshKey === overviewRefreshKey;
  const overviewAnalytics = overviewResultCurrent ? overviewResult?.analytics ?? null : null;
  const overviewHealth = overviewResultCurrent ? overviewResult?.health ?? null : null;
  const overviewAuxError = overviewResultCurrent ? overviewResult?.error ?? "" : "";
  const overviewAuxLoading = view === "overview" && !overviewResultCurrent;
  const changeView = useCallback((next: AdminView) => {
    setView(next); setPage(1); setSearch(""); setStatus(""); setCategoryFilter(""); setSelected(null); setMobileOpen(false); setModuleSearchOpen(false); setProfileMenuOpen(false); setModuleSearch(""); setData(null); setError(""); setLoading(Boolean(resourceFor[next]));
    if (next === "overview") setOverviewRefreshKey((value) => value + 1);
    router.push(`/admin-console?view=${encodeURIComponent(next)}`, { scroll: false });
  }, [router]);
  const refresh = () => {
    const resource = resourceFor[view];
    if (!resource) return;
    if (view === "overview") setOverviewRefreshKey((value) => value + 1);
    const params = new URLSearchParams();
    if (isListView(view)) {
      params.set("page", String(page)); params.set("page_size", view === "templates" ? "6" : "20");
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (status) params.set("status", status);
      if (view === "templates" && categoryFilter) params.set("category", categoryFilter);
    }
    if (view === "analytics") params.set("period_days", periodDays);
    const query = params.toString();
    setLoading(true); setError("");
    fetch(`/api/admin-console/${resource}/${query ? `?${query}` : ""}`, { cache: "no-store" })
      .then(async (response) => { const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(String(payload.detail || t.loadError)); setData(payload as AdminData); })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : t.loadError))
      .finally(() => setLoading(false));
  };

  async function signOut() {
    if (signOutBusy) return;
    setSignOutBusy(true); setSignOutError("");
    try {
      const response = await fetch("/api/admin-console/auth/logout", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(String(data.detail || (sw ? "Imeshindwa kufunga session ya msimamizi." : "Could not revoke the administrator session.")));
      }
      router.replace("/admin-console/login");
      router.refresh();
    } catch (reason) {
      setSignOutError(reason instanceof Error ? reason.message : (sw ? "Jaribu tena." : "Please try again."));
      setSignOutBusy(false);
    }
  }

  async function updateUserStatus() {
    if (view !== "users" || !selected?.id || actionReason.trim().length < 10) {
      setActionError(sw ? "Sababu lazima iwe na angalau herufi 10." : "Enter a reason with at least 10 characters.");
      return;
    }
    const nextActive = selected.active !== true;
    setActionBusy(true);
    setActionError("");
    try {
      const response = await fetch(`/api/admin-console/users/${encodeURIComponent(String(selected.id))}/status/`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextActive ? "active" : "suspended", reason: actionReason.trim() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(payload.detail || t.loadError));
      setSelected((current) => current ? { ...current, active: nextActive } : null);
      setActionReason("");
      setActionConfirm(false);
      refresh();
    } catch (reason: unknown) {
      setActionError(reason instanceof Error ? reason.message : t.loadError);
    } finally {
      setActionBusy(false);
    }
  }

  const navContent = (mobile: boolean) => (
    <>
      <div className={styles.brandRow}>
        <a href="/admin-console" className={styles.brand} aria-label="ApexKadi Admin Console">
          <BrandLogo size={39} />
          <span className={styles.brandCopy}><strong>Apex<span>Kadi</span></strong><small>{t.console.toUpperCase()}</small></span>
        </a>
        {mobile && <button className={styles.iconButton} type="button" aria-label={t.closeMenu} onClick={() => setMobileOpen(false)}><X size={19} /></button>}
      </div>
      <nav className={styles.navigation} aria-label={sw ? "Urambazaji wa usimamizi" : "Administration navigation"}>
        {groups.map((group) => <div className={styles.navGroup} key={group.en}>
          <p className={styles.groupLabel}>{sw ? group.sw : group.en}</p>
          {group.items.map(({ id, en, sw: swLabel, icon: Icon }) => {
            const selectedPage = view === id;
            return <button key={id} type="button" className={`${styles.navItem} ${selectedPage ? styles.navItemActive : ""}`} onClick={() => changeView(id)} aria-current={selectedPage ? "page" : undefined}>
              <Icon size={18} strokeWidth={1.8} aria-hidden="true" /><span>{sw ? swLabel : en}</span>
              {selectedPage && <span className={styles.activeMark} aria-hidden="true" />}
            </button>;
          })}
        </div>)}
      </nav>
      <div className={styles.sidebarBottom}>
        <div className={styles.adminProfile}>
          <span className={styles.avatar}>{initials(user.full_name)}</span>
          <span className={styles.profileText}><strong>{user.full_name}</strong><small>{t.admin}</small></span>
        </div>
      </div>
    </>
  );

  const unsupportedText = view === "support" ? t.supportGap : view === "pricing" ? t.pricingGap : t.settingsGap;
  const unsupportedTitle = view === "support" ? t.supportTitle : view === "pricing" ? t.pricingTitle : t.settingsTitle;
  const listColumns = columns[view] ?? [];
  const resultRows = Array.isArray(data?.results) ? data.results.map(asRecord) : [];
  const totalPages = Number(data?.total_pages ?? 1);
  const totalCount = Number(data?.count ?? 0);
  const listPageSize = view === "templates" ? 6 : 20;

  const exportCurrentData = () => {
    if (view === "overview") {
      const metrics = asRecord(data?.metrics);
      const analyticsSummary = asRecord(overviewAnalytics?.summary);
      const rows = [
        ...Object.entries(metrics).map(([metric, value]) => ({ metric, value })),
        ...Object.entries(analyticsSummary).map(([metric, value]) => ({ metric: `selected_period_${metric}`, value })),
      ];
      downloadCsv("apexkadi-overview.csv", rows);
      return;
    }
    downloadCsv(`apexkadi-${view}.csv`, resultRows);
  };

  const moduleSearchResults = groups.flatMap((group) => group.items).filter((item) => `${item.en} ${item.sw}`.toLowerCase().includes(moduleSearch.trim().toLowerCase()));

  return (
    <div className={styles.console} data-admin-console>
      <aside className={styles.sidebar}>{navContent(false)}</aside>
      <div className={`${styles.mobileLayer} ${mobileOpen ? styles.mobileLayerOpen : ""}`}>
        <button type="button" className={styles.mobileShade} aria-label={t.closeMenu} onClick={() => setMobileOpen(false)} />
        <aside className={`${styles.sidebar} ${styles.mobileSidebar}`}>{navContent(true)}</aside>
      </div>
      <div className={styles.workspace}>
        <header className={styles.header}>
          <div className={styles.breadcrumb}>
            <button type="button" className={`${styles.iconButton} ${styles.mobileMenuButton}`} aria-label={t.openMenu} onClick={() => setMobileOpen(true)}><Menu size={19} /></button>
            <span className={styles.rootCrumb}>{t.console}</span><ChevronRight size={14} aria-hidden="true" /><strong>{sw ? activeItem.sw : activeItem.en}</strong>
          </div>
          <div className={styles.headerActions}>
            <button type="button" className={styles.iconButton} onClick={() => { setModuleSearchOpen((value) => !value); setModuleSearch(""); }} aria-label={t.searchModules} title={t.searchModules}><Search size={18} aria-hidden="true" /></button>
            <button type="button" className={styles.iconButton} onClick={() => changeView("notifications")} aria-label={t.openDeliveryLogs} title={t.openDeliveryLogs}><Bell size={18} aria-hidden="true" /></button>
            <button type="button" className={styles.iconButton} onClick={() => setLanguage(sw ? "en" : "sw")} aria-label={sw ? "Switch language to English" : "Badili lugha kwenda Kiswahili"}>{t.lang}</button>
            <button type="button" className={styles.iconButton} onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")} aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>{resolvedTheme === "dark" ? <Sun size={18} /> : <Moon size={18} />}</button>
            <span className={styles.headerDivider} />
            <button type="button" className={styles.profileButton} onClick={() => setProfileMenuOpen((value) => !value)} aria-expanded={profileMenuOpen} aria-haspopup="menu" title={sw ? "Chaguo za akaunti" : "Account options"}><span className={styles.avatar}>{initials(user.full_name)}</span><span className={styles.headerName}>{user.full_name}</span><ChevronDown size={15} aria-hidden="true" /></button>
          </div>
        </header>
        {profileMenuOpen && <><button type="button" className={styles.profileMenuBackdrop} onClick={() => setProfileMenuOpen(false)} aria-label={t.close} /><div className={styles.profileMenu} role="menu"><div className={styles.profileMenuIdentity}><strong>{user.full_name}</strong><small>{user.email}</small></div>{signOutError && <p role="alert" className={styles.profileMenuError}>{signOutError}</p>}<button type="button" role="menuitem" disabled={signOutBusy} onClick={signOut}><LogOut size={16} />{signOutBusy ? (sw ? "Inafunga…" : "Signing out…") : t.logout}</button></div></>}
        {moduleSearchOpen && <section className={styles.moduleSearchPanel} role="dialog" aria-label={t.searchModules}>
          <div className={styles.moduleSearchTop}><label className={styles.searchField}><Search size={17} aria-hidden="true" /><input autoFocus value={moduleSearch} onChange={(event) => setModuleSearch(event.target.value)} placeholder={t.searchModulesHint} /></label><button type="button" className={styles.iconButton} onClick={() => setModuleSearchOpen(false)} aria-label={t.close}><X size={17} /></button></div>
          <div className={styles.moduleSearchResults}>{moduleSearchResults.length ? moduleSearchResults.map((item) => <button type="button" key={item.id} onClick={() => changeView(item.id)}><item.icon size={17} aria-hidden="true" /><span>{sw ? item.sw : item.en}</span><ChevronRight size={15} aria-hidden="true" /></button>) : <p>{t.noRecords}</p>}</div>
        </section>}
        <main className={styles.main}>
          <div className={styles.pageHeader}>
            <div><h1>{view === "overview" ? t.overview : (sw ? activeItem.sw : activeItem.en)}</h1><p>{view === "overview" ? t.subtitle : (t.pageDescriptions[view] || t.unsupported)}</p></div>
            <div className={styles.pageActions}>
              {view === "overview" && <>
                <label className={styles.rangeField}><span className={styles.srOnly}>{sw ? "Kipindi cha takwimu" : "Analytics period"}</span><select value={periodDays} onChange={(event) => setPeriodDays(event.target.value)}><option value="7">{t.last7Days}</option><option value="30">{t.last30Days}</option><option value="90">{t.last90Days}</option></select></label>
                <button type="button" className={`${styles.refreshButton} ${styles.primaryButton}`} onClick={exportCurrentData} disabled={!data}><Download size={15} aria-hidden="true" />{t.exportOverview}</button>
                <button type="button" className={styles.refreshButton} onClick={refresh} disabled={loading || overviewAuxLoading}><RefreshCw size={15} className={loading || overviewAuxLoading ? styles.spinning : ""} aria-hidden="true" />{t.refresh}</button>
              </>}
              {resourceFor[view] && view !== "overview" && <button type="button" className={styles.refreshButton} onClick={refresh} disabled={loading}><RefreshCw size={16} className={loading ? styles.spinning : ""} aria-hidden="true" />{t.refresh}</button>}
            </div>
          </div>

          {view === "overview" && !loading && !error && data && <Overview data={data} analytics={overviewAnalytics} health={overviewHealth} auxiliaryLoading={overviewAuxLoading} auxiliaryError={overviewAuxError} periodDays={Number(periodDays)} t={t} sw={sw} onNavigate={changeView} />}
          {view === "analytics" && !loading && !error && data && <Analytics data={data} sw={sw} />}
          {view === "system-health" && !loading && !error && data && <Health data={data} sw={sw} />}
          {view === "security" && !loading && !error && data && <Security data={data} sw={sw} />}

          {isListView(view) && <>
            {!loading && !error && <SummaryCards view={view} data={data} sw={sw} />}
            <div className={styles.toolbar}>
              <label className={styles.searchField}><Search size={17} aria-hidden="true" /><span className={styles.srOnly}>{view === "users" ? t.searchUsers : t.search}</span><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); setLoading(true); setError(""); }} placeholder={view === "users" ? t.searchUsers : t.search} /></label>
              {filterOptions(view, sw).length > 0 && <label className={`${styles.filterField} ${view === "users" ? styles.userFilterField : ""}`}><span className={view === "users" ? styles.srOnly : ""}>{t.filter}</span><select aria-label={t.filter} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); setLoading(true); setError(""); }}><option value="">{view === "users" ? t.allUsers : t.all}</option>{filterOptions(view, sw).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
              {view === "templates" && <label className={styles.filterField}><span>{sw ? "Aina" : "Category"}</span><select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(1); setLoading(true); setError(""); }}><option value="">{sw ? "Aina zote" : "All categories"}</option>{(Array.isArray(data?.categories) ? data.categories : []).filter((value): value is string => typeof value === "string" && value.length > 0).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>}
              {!loading && !error && <button type="button" className={styles.exportButton} onClick={exportCurrentData} disabled={!resultRows.length}><Download size={15} aria-hidden="true" />{t.exportCsv}</button>}
            </div>
            {loading ? <LoadingState text={t.loading} /> : error ? <ErrorState message={error} action={t.tryAgain} retry={refresh} /> : view === "templates" ? <TemplateGallery rows={resultRows} onSelect={(record) => { setSelected(record); setActionReason(""); setActionError(""); setActionConfirm(false); }} locale={locale} sw={sw} /> : <RecordTable view={view} rows={resultRows} columns={listColumns} onSelect={(record) => { setSelected(record); setActionReason(""); setActionError(""); setActionConfirm(false); }} locale={locale} sw={sw} />}
            {!loading && !error && totalCount > 0 && <div className={styles.pagination}><span>{t.showing} {Math.min((page - 1) * listPageSize + 1, totalCount)}–{Math.min(page * listPageSize, totalCount)} {t.of} {totalCount} {t.records}</span><div><button type="button" disabled={page <= 1} onClick={() => { setLoading(true); setPage((value) => Math.max(1, value - 1)); }}><ChevronLeft size={16} />{t.previous}</button><span>{page} / {totalPages}</span><button type="button" disabled={page >= totalPages} onClick={() => { setLoading(true); setPage((value) => Math.min(totalPages, value + 1)); }}>{t.next}<ChevronRight size={16} /></button></div></div>}
          </>}

          {view === "overview" && loading && <LoadingState text={t.loading} />}
          {view === "analytics" && loading && <LoadingState text={t.loading} />}
          {view === "system-health" && loading && <LoadingState text={t.loading} />}
          {view === "security" && loading && <LoadingState text={t.loading} />}
          {!isListView(view) && resourceFor[view] && error && <ErrorState message={error} action={t.tryAgain} retry={refresh} />}
          {!resourceFor[view] && <section className={styles.unavailableCard}><span className={styles.unavailableIcon}><Database size={22} aria-hidden="true" /></span><h2>{unsupportedTitle}</h2><p>{unsupportedText}</p><small>{t.noFake}</small></section>}
        </main>
        <footer className={styles.footer}><span>© {new Date().getFullYear()} ApexKadi</span><span>{t.console} · {t.mfa}</span></footer>
      </div>

      {selected && <div className={styles.drawerLayer}>
        <button type="button" className={styles.drawerShade} aria-label={t.close} onClick={() => setSelected(null)} />
        <aside className={styles.drawer} role="dialog" aria-modal="true" aria-label={t.details}>
          <div className={styles.drawerHeader}><div><small>{t.details}</small><h2>{textValue(selected[listColumns.find((column) => column.primary)?.key || "id"])}</h2></div><button ref={drawerCloseRef} type="button" className={styles.iconButton} aria-label={t.close} onClick={() => setSelected(null)}><X size={18} /></button></div>
          <div className={styles.drawerBody}>{Object.entries(selected).filter(([key]) => key !== "deliveries" && key !== "preview_image").map(([key, value]) => <div className={styles.detailItem} key={key}><span>{fieldLabel(key, humanize(key), sw)}</span><strong>{valueLabel(key, value as RecordValue, sw, locale)}</strong></div>)}
            {Array.isArray(selected.deliveries) && selected.deliveries.length > 0 && <div className={styles.deliveryDetails}><h3>{sw ? "Hali ya utumaji" : "Delivery states"}</h3>{selected.deliveries.map((delivery, index) => { const item = asRecord(delivery); return <div className={styles.detailItem} key={index}><span>{textValue(item.channel)}</span><strong>{textValue(item.status)}</strong></div>; })}</div>}
            {view === "users" && <section className={styles.userActionPanel}>
              <h3>{t.statusAction}</h3>
              <label htmlFor="admin-status-reason">{t.reason}</label>
              <textarea id="admin-status-reason" value={actionReason} onChange={(event) => { setActionReason(event.target.value); setActionError(""); setActionConfirm(false); }} maxLength={500} rows={4} placeholder={t.reasonHint} />
              <small>{t.reasonHint}</small>
              {actionError && <p className={styles.actionError} role="alert">{actionError}</p>}
              {String(selected.id) === String(user.id) && selected.active === true && <small className={styles.actionError}>{t.selfActionDisabled}</small>}
              {actionConfirm ? <div className={styles.actionConfirmation} role="group" aria-label={t.confirm}>
                <p>{selected.active === true ? t.confirmSuspend : t.confirmReactivate}</p>
                <div><button type="button" onClick={() => setActionConfirm(false)} disabled={actionBusy}>{t.cancel}</button><button type="button" className={selected.active === true ? styles.statusActionDanger : ""} onClick={updateUserStatus} disabled={actionBusy}>{actionBusy ? t.saving : t.confirm}</button></div>
              </div> : <button type="button" className={`${styles.statusActionButton} ${selected.active === true ? styles.statusActionDanger : ""}`} disabled={actionBusy || actionReason.trim().length < 10 || (String(selected.id) === String(user.id) && selected.active === true)} onClick={() => setActionConfirm(true)}>
                {selected.active === true ? t.suspend : t.reactivate}
              </button>}
            </section>}
          </div>
        </aside>
      </div>}
    </div>
  );
}

function LoadingState({ text }: { text: string }) { return <div className={styles.loadingState} role="status"><span className={styles.spinner} />{text}</div>; }
function ErrorState({ message, action, retry }: { message: string; action: string; retry: () => void }) { return <div className={styles.errorState} role="alert"><p>{message}</p><button type="button" onClick={retry}><RefreshCw size={15} />{action}</button></div>; }

function RecordTable({ view, rows, columns: cols, onSelect, locale, sw }: { view: AdminView; rows: AdminRecord[]; columns: Array<{ key: string; label: string; primary?: boolean }>; onSelect: (record: AdminRecord) => void; locale: string; sw: boolean }) {
  const t = copy[sw ? "sw" : "en"];
  const tableGridStyle = view === "users"
    ? { gridTemplateColumns: "minmax(230px, 1.7fr) minmax(130px, 1fr) minmax(80px, .55fr) minmax(125px, .8fr) minmax(105px, .8fr) 78px" }
    : { gridTemplateColumns: `minmax(160px, 1.45fr) repeat(${Math.max(0, cols.length - 1)}, minmax(90px, 1fr)) 22px` };
  if (!rows.length) return <div className={styles.emptyState}><Search size={24} aria-hidden="true" /><h2>{t.noRecords}</h2><p>{t.noRecordsHint}</p></div>;
  return <div className={styles.tableCard}>
    <div className={`${styles.tableHead} ${view === "users" ? styles.userTableHead : ""}`} style={tableGridStyle} role="row">{cols.map((column) => <span key={column.key} role="columnheader">{fieldLabel(column.key, column.label, sw)}</span>)}<span /> </div>
    <div className={styles.tableRows}>
      {rows.map((record, index) => <button type="button" className={`${styles.recordRow} ${view === "users" ? styles.userTableRow : ""}`} style={tableGridStyle} key={String(record.id ?? record.reference ?? index)} onClick={() => onSelect(record)} aria-label={`${t.details}: ${textValue(record[cols.find((column) => column.primary)?.key || "id"])}`}>
        {cols.map((column) => {
          const value = record[column.key] as RecordValue;
          const display = valueLabel(column.key, value, sw, locale);
          const pill = ["status", "severity", "active", "verified"].includes(column.key);
          const userPrimary = view === "users" && column.primary;
          return <span key={column.key} className={`${styles.recordCell} ${column.primary ? styles.primaryCell : ""}`} data-label={fieldLabel(column.key, column.label, sw)}>
            {column.primary && typeof value === "string" && <span className={styles.recordAvatar}>{initials(value)}</span>}
            {userPrimary ? <span className={`${styles.recordText} ${styles.userIdentity}`}><strong>{display}</strong><small>{textValue(record.email as RecordValue)}</small></span> : <span className={styles.recordText}>{pill ? <span className={`${styles.statusPill} ${statusClass(textValue(value))}`}>{view === "users" && column.key === "status" && <i aria-hidden="true" />}{display}</span> : display}</span>}
          </span>;
        })}
        {view === "users" ? <span className={styles.userRowAction}>{t.userDetails}<ChevronRight size={15} aria-hidden="true" /></span> : <ChevronRight className={styles.rowChevron} size={16} aria-hidden="true" />}
      </button>)}
    </div>
  </div>;
}

function seriesValues(rows: unknown, startValue: unknown, count: number) {
  const start = typeof startValue === "string" ? new Date(`${startValue.slice(0, 10)}T12:00:00`) : new Date();
  const valuesByDate = new Map<string, number>();
  if (Array.isArray(rows)) rows.map(asRecord).forEach((row) => { if (typeof row.date === "string") valuesByDate.set(row.date.slice(0, 10), Number(row.count || 0)); });
  return Array.from({ length: count + 1 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return { date: key, count: valuesByDate.get(key) || 0 };
  });
}

function GrowthChart({ analytics, periodDays, locale, t }: { analytics: AdminData | null; periodDays: number; locale: string; t: typeof copy.en | typeof copy.sw }) {
  const sw = locale.startsWith("sw");
  const daily = asRecord(analytics?.daily);
  const previousDaily = asRecord(analytics?.previous_daily);
  const current = seriesValues(daily.users, analytics?.range_start, periodDays);
  const previous = seriesValues(previousDaily.users, analytics?.previous_start_date, periodDays);
  const currentTotal = current.reduce((sum, item) => sum + item.count, 0);
  const previousTotal = previous.reduce((sum, item) => sum + item.count, 0);
  const maximum = Math.max(1, ...current.map((item) => item.count), ...previous.map((item) => item.count));
  const left = 34;
  const right = 528;
  const top = 16;
  const bottom = 160;
  const pointList = (items: Array<{ date: string; count: number }>) => items.map((item, index) => ({
    x: left + (items.length <= 1 ? 0 : (right - left) * index / (items.length - 1)),
    y: bottom - (bottom - top) * item.count / maximum,
  }));
  const pathFor = (items: Array<{ date: string; count: number }>) => pointList(items).map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
  const currentPath = pathFor(current);
  const previousPath = pathFor(previous);
  const areaPath = `${currentPath} L ${right} ${bottom} L ${left} ${bottom} Z`;
  const labelIndexes = [...new Set([0, Math.floor((current.length - 1) / 4), Math.floor((current.length - 1) / 2), Math.floor((current.length - 1) * 3 / 4), current.length - 1])];
  const dateLabel = (value: string) => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(`${value}T12:00:00`));
  const delta = previousTotal ? ((currentTotal - previousTotal) / previousTotal) * 100 : null;
  return <section className={styles.panel}>
    <div className={styles.panelHeader}><div><h2>{t.growthTitle}</h2><p>{t.growthDescription}</p></div><span className={styles.chartPeriod}>{periodDays} {sw ? "siku" : "days"}</span></div>
    {analytics ? <>
      <div className={styles.chartSummary}><strong>{numberLabel(currentTotal, locale)}</strong>{delta === null ? <span className={styles.chartNeutral}>{sw ? "Kipindi cha sasa" : "Current period"}</span> : <span className={delta >= 0 ? styles.chartPositive : styles.chartNegative}>{delta >= 0 ? "+" : ""}{delta.toFixed(1)}%</span>}<small>{sw ? "ikilinganishwa na" : "vs."} {numberLabel(previousTotal, locale)} {sw ? "kipindi kilichotangulia" : "previous period"}</small></div>
      {currentTotal || previousTotal ? <svg className={styles.growthChart} viewBox="0 0 540 187" role="img" aria-label={`${t.growthTitle}: ${numberLabel(currentTotal, locale)} ${sw ? "usajili wa sasa" : "current registrations"}`}>
        <defs><linearGradient id="admin-growth-fill" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#c99a2e" stopOpacity=".24" /><stop offset="1" stopColor="#c99a2e" stopOpacity=".015" /></linearGradient></defs>
        {[0, 1, 2, 3, 4].map((index) => { const y = top + (bottom - top) * index / 4; const label = Math.round(maximum * (4 - index) / 4); return <g key={index}><line className={styles.chartGridline} x1={left} y1={y} x2={right} y2={y} /><text className={styles.chartAxisText} x="0" y={y + 4}>{label}</text></g>; })}
        <path d={areaPath} fill="url(#admin-growth-fill)" /><path d={previousPath} className={styles.chartPreviousLine} /><path d={currentPath} className={styles.chartCurrentLine} />
        {labelIndexes.map((index) => <text className={styles.chartAxisText} key={current[index].date} x={left + (right - left) * index / (current.length - 1)} y="181" textAnchor={index === 0 ? "start" : index === current.length - 1 ? "end" : "middle"}>{dateLabel(current[index].date)}</text>)}
      </svg> : <div className={styles.inlineEmpty}>{t.noTrend}</div>}
      <div className={styles.chartLegend}><span><i className={styles.currentKey} />{t.currentPeriod}</span><span><i className={styles.previousKey} />{t.previousPeriod}</span></div>
    </> : <div className={styles.inlineEmpty}>{t.noTrend}</div>}
  </section>;
}

function ChannelPanel({ analytics, sw, t }: { analytics: AdminData | null; sw: boolean; t: typeof copy.en | typeof copy.sw }) {
  const channels = Array.isArray(analytics?.delivery_by_channel) ? analytics.delivery_by_channel.map(asRecord) : [];
  const total = channels.reduce((sum, item) => sum + Number(item.total || 0), 0);
  const colors = ["#c99a2e", "#435c80", "#9aa9bd", "#718096"];
  const gradient = channels.map((item, index) => {
    const start = channels.slice(0, index).reduce((sum, previous) => sum + (total ? Number(previous.total || 0) * 100 / total : 0), 0);
    const end = start + (total ? Number(item.total || 0) * 100 / total : 0);
    return `${colors[index % colors.length]} ${start.toFixed(2)}% ${end.toFixed(2)}%`;
  }).join(", ");
  const sent = channels.reduce((sum, item) => sum + Number(item.sent || 0), 0);
  const failed = channels.reduce((sum, item) => sum + Number(item.failed || 0), 0);
  return <section className={styles.panel}>
    <div className={styles.panelHeader}><div><h2>{t.deliveryTitle}</h2><p>{t.deliveryDescription}</p></div><Bell size={18} aria-hidden="true" /></div>
    {total ? <>
      <div className={styles.deliverySummary}><div className={styles.donut} style={{ background: `conic-gradient(${gradient})` }} role="img" aria-label={`${numberLabel(total, sw ? "sw-TZ" : "en-TZ")} ${sw ? "rekodi za utumaji" : "delivery records"}`}><div>{numberLabel(total, sw ? "sw-TZ" : "en-TZ")}<small>{sw ? "Jumla ya rekodi" : "Delivery records"}</small></div></div>
        <div className={styles.channelLegend}>{channels.map((item, index) => <div key={String(item.channel)}><span className={styles.channelSwatch} style={{ background: colors[index % colors.length] }} /><span>{textValue(item.channel)}</span><b>{Math.round(Number(item.total || 0) * 100 / total)}%</b></div>)}</div>
      </div>
      <div className={styles.deliveryFoot}><div><small>{t.sentLabel}</small><strong className={styles.chartPositive}>{numberLabel(sent, sw ? "sw-TZ" : "en-TZ")}</strong></div><div><small>{t.failedLabel}</small><strong className={failed ? styles.chartNegative : ""}>{numberLabel(failed, sw ? "sw-TZ" : "en-TZ")}</strong></div></div>
    </> : <div className={styles.inlineEmpty}>{t.noDeliveries}</div>}
  </section>;
}

function Overview({ data, analytics, health, auxiliaryLoading, auxiliaryError, periodDays, t, sw, onNavigate }: { data: AdminData; analytics: AdminData | null; health: AdminData | null; auxiliaryLoading: boolean; auxiliaryError: string; periodDays: number; t: typeof copy.en | typeof copy.sw; sw: boolean; onNavigate: (view: AdminView) => void }) {
  const metrics = asRecord(data.metrics);
  const locale = sw ? "sw-TZ" : "en-TZ";
  const cards: Array<{ icon: LucideIcon; label: string; value: string; note: string; dark?: boolean }> = [
    { icon: UsersRound, label: sw ? "Watumiaji wote" : "Total users", value: numberLabel(metrics.users_total, locale), note: t.allTime },
    { icon: CalendarDays, label: t.activeEvents, value: numberLabel(metrics.events_active, locale), note: sw ? "Matukio hai sasa" : "Currently active events" },
    { icon: Bell, label: t.sent, value: numberLabel(metrics.deliveries_sent, locale), note: sw ? "Rekodi za utumaji zilizotumwa" : "Delivery records marked sent" },
    { icon: CircleDollarSign, label: sw ? "Kiasi cha ledger" : "Wallet ledger volume", value: moneyLabel(metrics.completed_wallet_ledger_amount, locale), note: t.ledgerNote, dark: true },
  ];
  const activity = Array.isArray(data.recent_activity) ? data.recent_activity.map(asRecord) : [];
  const transactions = Array.isArray(data.recent_transactions) ? data.recent_transactions.map(asRecord) : [];
  const services = Array.isArray(health?.services) ? health.services.map(asRecord) : [];
  const activityDetail = (item: AdminRecord) => `${textValue(item.entity_type)} · ${textValue(item.actor)}`;
  return <>
    <div className={styles.statsGrid}>{cards.map((card) => <StatsCard key={card.label} icon={card.icon} label={card.label} value={card.value} note={card.note} dark={card.dark} />)}</div>
    <div className={styles.overviewGrid}>
      <GrowthChart analytics={analytics} periodDays={periodDays} locale={locale} t={t} />
      <ChannelPanel analytics={analytics} sw={sw} t={t} />
    </div>
    {auxiliaryError && <p className={styles.auxiliaryError} role="status">{auxiliaryError}</p>}
    <div className={`${styles.overviewGrid} ${styles.activityHealthGrid}`}>
      <section className={styles.panel}><div className={styles.panelHeader}><div><h2>{t.recent}</h2><p>{sw ? "Shughuli halisi kutoka kwenye audit log." : "Latest records from the existing audit log."}</p></div><button type="button" className={styles.textLink} onClick={() => onNavigate("audit-logs")}>{t.auditLink}<ChevronRight size={15} /></button></div>
        {activity.length ? <div className={styles.activityList}>{activity.map((item, index) => <div className={styles.activityRow} key={String(item.id ?? index)}><span className={styles.activityIcon}><ClipboardList size={16} /></span><div><strong>{textValue(item.action)}</strong><small>{activityDetail(item)}</small></div><time>{formatDate(item.created_at as RecordValue, locale)}</time></div>)}</div> : <div className={styles.inlineEmpty}>{t.emptyActivity}</div>}
      </section>
      <section className={styles.panel}><div className={styles.panelHeader}><div><h2>{sw ? "Hali ya mfumo" : "System health"}</h2><p>{health ? `${sw ? "Ukaguzi wa mwisho" : "Last checked"}: ${formatDate(health.checked_at as RecordValue, locale)}` : (sw ? "Ukaguzi salama wa huduma" : "Safe service checks")}</p></div><button type="button" className={styles.textLink} onClick={() => onNavigate("system-health")}>{sw ? "Angalia hali" : "View status"}<ChevronRight size={15} /></button></div>
        {auxiliaryLoading ? <div className={styles.inlineEmpty}><span className={styles.spinner} /></div> : services.length ? <div className={styles.healthList}>{services.slice(0, 4).map((service) => { const serviceStatus = textValue(service.status); return <div className={styles.healthRow} key={String(service.name)}><span className={`${styles.healthDot} ${statusClass(serviceStatus)}`} /><div><strong>{textValue(service.name)}</strong><small>{serviceStatus === "unknown" ? (sw ? "Hakuna ukaguzi wa mtoa huduma uliowekwa" : "No provider health integration configured") : textValue(service.summary)}</small></div><span className={`${styles.statusPill} ${statusClass(serviceStatus)}`}>{valueLabel("status", service.status as RecordValue, sw, locale)}</span></div>; })}</div> : <div className={styles.inlineEmpty}>{sw ? "Hali ya mfumo haipatikani." : "System health data is unavailable."}</div>}
      </section>
    </div>
    <section className={`${styles.panel} ${styles.recentTransactions}`}><div className={styles.panelHeader}><div><h2>{t.recentTransactions}</h2><p>{t.recentTransactionsHint}</p></div><button type="button" className={styles.textLink} onClick={() => onNavigate("payments")}>{sw ? "Tazama ledger" : "View ledger"}<ChevronRight size={15} /></button></div>
      {transactions.length ? <div className={styles.transactionList}>{transactions.map((item, index) => <div className={styles.transactionRow} key={String(item.id ?? index)}><span className={styles.activityIcon}><WalletCards size={16} /></span><div className={styles.transactionMain}><strong>{textValue(item.owner)}</strong><small>{textValue(item.reference)} · {textValue(item.provider)}</small></div><span className={styles.transactionDirection}>{valueLabel("direction", item.direction as RecordValue, sw, locale)}</span><strong className={styles.transactionAmount}>{moneyLabel(item.amount, locale)}</strong><span className={`${styles.statusPill} ${statusClass(textValue(item.status))}`}>{valueLabel("status", item.status as RecordValue, sw, locale)}</span><time>{formatDate(item.created_at as RecordValue, locale)}</time></div>)}</div> : <div className={styles.inlineEmpty}>{t.noTransactions}</div>}
    </section>
  </>;
}

function Analytics({ data, sw }: { data: AdminData; sw: boolean }) {
  const summary = asRecord(data.summary);
  const locale = sw ? "sw-TZ" : "en-TZ";
  const cards = [
    [UsersRound, sw ? "Watumiaji wapya" : "New users", summary.new_users],
    [CalendarDays, sw ? "Matukio mapya" : "New events", summary.new_events],
    [Bell, sw ? "Rekodi za utumaji" : "Delivery records", summary.delivery_records],
    [Check, sw ? "Majibu ya RSVP" : "RSVP responses", summary.rsvp_responses],
  ] as const;
  return <>
    <div className={styles.statsGrid}>{cards.map(([Icon, label, value]) => <StatsCard key={label} icon={Icon} label={label} value={numberLabel(value, locale)} note={sw ? `${data.period_days || 30} siku zilizopita` : `Last ${data.period_days || 30} days`} />)}</div>
    <div className={styles.overviewGrid}><GrowthChart analytics={data} periodDays={Number(data.period_days || 30)} locale={locale} t={copy[sw ? "sw" : "en"]} /><ChannelPanel analytics={data} sw={sw} t={copy[sw ? "sw" : "en"]} /></div>
  </>;
}

function TemplateGallery({ rows, onSelect, locale, sw }: { rows: AdminRecord[]; onSelect: (record: AdminRecord) => void; locale: string; sw: boolean }) {
  const t = copy[sw ? "sw" : "en"];
  if (!rows.length) return <div className={styles.emptyState}><LayoutTemplate size={25} aria-hidden="true" /><h2>{t.noRecords}</h2><p>{t.noRecordsHint}</p></div>;
  return <div className={styles.templateGrid}>{rows.map((record) => {
    const preview = typeof record.preview_image === "string" && /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(record.preview_image) && record.preview_image.length <= 400_000 ? record.preview_image : "";
    const colors = {
      background: validCssColor(record.background_color, "#f1f5f9"),
      text: validCssColor(record.text_color, "#334155"),
      accent: validCssColor(record.accent_color, "#c99a2e"),
      primary: validCssColor(record.primary_color, "#111827"),
    };
    return <button type="button" className={styles.templateCard} key={String(record.id)} onClick={() => onSelect(record)} aria-label={`${sw ? "Maelezo ya muundo" : "Template details"}: ${textValue(record.name)}`}>
      {preview ? <span className={styles.templatePreview} role="img" aria-label={`${textValue(record.name)} ${sw ? "preview" : "preview image"}`} style={{ backgroundImage: `url("${preview}")` }} /> : <span className={styles.templatePreviewEmpty} style={{ background: colors.background, color: colors.text }}><LayoutTemplate size={26} /><small>{record.has_preview === true ? (sw ? "Preview haipatikani" : "Preview unavailable") : (sw ? "Hakuna picha ya preview" : "No preview image")}</small><i style={{ background: colors.primary }} /><i style={{ background: colors.accent }} /></span>}
      <span className={styles.templateInfo}><strong>{textValue(record.name)}</strong><small>{textValue(record.category)} · {textValue(record.style)}</small><span className={styles.templateMeta}><span className={`${styles.statusPill} ${record.premium === true ? styles.statusWarn : styles.statusNeutral}`}>{record.premium === true ? "Premium" : (sw ? "Kawaida" : "Standard")}</span><time>{formatDate(record.created_at as RecordValue, locale)}</time></span></span>
    </button>;
  })}</div>;
}

function Health({ data, sw }: { data: AdminData; sw: boolean }) {
  const services = Array.isArray(data.services) ? data.services.map(asRecord) : [];
  const serviceNames: Record<string, string> = sw ? { "Django API": "Django API", Database: "Hifadhidata", "WhatsApp Business": "WhatsApp Business", NextSMS: "NextSMS", "Email delivery": "Utumaji wa barua pepe", "Payment provider": "Mtoa huduma wa malipo" } : {};
  const summaryTranslations: Record<string, string> = {
    "This authenticated health request completed.": "Ombi hili la ukaguzi limemalizika.",
    "Database connection check succeeded.": "Ukaguzi wa muunganisho wa hifadhidata umefanikiwa.",
    "Database connection check failed.": "Ukaguzi wa muunganisho wa hifadhidata umeshindwa.",
    "No safe provider health-check integration is configured.": "Hakuna muunganisho salama wa ukaguzi wa mtoa huduma uliowekwa.",
  };
  const locale = sw ? "sw-TZ" : "en-TZ";
  return <section className={styles.panel}><div className={styles.panelHeader}><div><h2>{sw ? "Huduma zilizokaguliwa" : "Checked services"}</h2><p>{sw ? "Ukaguzi wa mwisho" : "Last checked"}: {formatDate(data.checked_at as RecordValue, sw ? "sw-TZ" : "en-TZ")}</p></div><Activity size={19} /></div>
    <div className={styles.healthList}>{services.map((service) => { const rawStatus = textValue(service.status); const rawSummary = textValue(service.summary); return <div className={styles.healthRow} key={String(service.name)}><span className={`${styles.healthDot} ${statusClass(rawStatus)}`} /><div><strong>{serviceNames[textValue(service.name)] || textValue(service.name)}</strong><small>{sw ? (summaryTranslations[rawSummary] || rawSummary) : rawSummary}</small></div><span className={`${styles.statusPill} ${statusClass(rawStatus)}`}>{valueLabel("status", service.status as RecordValue, sw, locale)}</span></div>; })}</div>
  </section>;
}

function Security({ data, sw }: { data: AdminData; sw: boolean }) {
  const roles = Array.isArray(data.roles) ? data.roles.map(asRecord) : [];
  const roleNames: Record<string, string> = { super_admin: sw ? "Msimamizi mkuu" : "Super Admin", event_host: sw ? "Mwenyeji wa tukio" : "Event Host", usher: sw ? "Mkaribishaji" : "Usher" };
  return <>
    <div className={styles.statsGrid}><StatsCard icon={ShieldCheck} label={sw ? "MFA kwa wasimamizi" : "Admin MFA"} value={data.mfa_required_for_admin_console ? (sw ? "Lazima" : "Required") : (sw ? "Haipo" : "Not required")} note={sw ? "Inahakikiwa na backend" : "Enforced by the backend"} /><StatsCard icon={UsersRound} label={sw ? "Akaunti zenye MFA" : "Accounts with MFA"} value={Number(data.mfa_enabled || 0).toLocaleString(sw ? "sw-TZ" : "en-TZ")} note={sw ? "Kutoka kwenye akaunti zilizopo" : "Across existing accounts"} /></div>
    <section className={styles.panel}><div className={styles.panelHeader}><div><h2>{sw ? "Majukumu yaliyopo" : "Existing account roles"}</h2><p>{sw ? "Majukumu haya yanasimamiwa na mfumo wa sasa wa watumiaji." : "These roles come from the current user model."}</p></div><ShieldCheck size={19} /></div>
      <div className={styles.roleList}>{roles.map((role) => <div className={styles.roleRow} key={String(role.role)}><span>{roleNames[String(role.role)] || textValue(role.role)}</span><strong>{textValue(role.count)}</strong></div>)}</div>
    </section>
  </>;
}
