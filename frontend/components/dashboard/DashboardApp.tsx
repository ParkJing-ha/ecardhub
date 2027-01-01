"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { PublicUser } from "../../utils/types";
import { useAppPreferences } from "../AppPreferencesProvider";
import { BottomNav, Header, Sidebar } from "./DashboardShell";
import { useIsMobile } from "./hooks";
import { DASHBOARD_DATA_CHANGED } from "@/lib/dashboard-updates";
import { ApexLoader } from "@/components/ApexLoader";

import type { ApiEvent, Event, EventCategory, View } from "./types";

import { ContributionsView } from "./views/ContributionsView";
import { CreateEventView } from "./views/CreateEventView";
import { DashboardView } from "./views/DashboardView";
import { EventsView } from "./views/EventsView";
import { GuestListView } from "./views/GuestListView";
import { AccountSettingsView } from "./views/AccountSettingsView";
import { ProfileView } from "./views/ProfileView";
import { QRVerifyView } from "./views/QRVerifyView";
import { SendInvitesView } from "./views/SendInvitesView";
import { TemplatesView } from "./views/TemplatesView";
import { WalletView } from "./views/WalletView";
import { CardManagementView } from "./views/CardManagementView";
import shellStyles from "./DashboardShell.module.css";

const eventTypeMap: Record<string, EventCategory> = {
  wedding: "Wedding",
  graduation: "Graduation",
  birthday: "Birthday",
  kitchen_party: "Kitchen Party",
  holiday: "Holiday",
  anniversary: "Anniversary",
  send_off: "Send-off",
  custom_ceremony: "Custom Ceremony",
};

const VALID_VIEWS: View[] = [
  "dashboard",
  "events",
  "cards",
  "create-event",
  "templates",
  "guests",
  "send",
  "qr-verify",
  "wallet",
  "contributions",
  "profile",
  "settings",
];

function convertApiEvent(event: ApiEvent): Event {
  return {
    id: String(event.id),

    title: event.title,

    category: eventTypeMap[event.event_type] ?? "Custom Ceremony",

    date: event.event_date,

    venue: event.venue,

    status:
      event.status === "draft"
        ? "Draft"
        : event.status === "active"
          ? "Active"
          : "Completed",

    guestCount: event.guest_count,

    sentCount: event.sent_count,

    rsvpCount: event.rsvp_count,
    checkedInCount: event.checked_in_count,
    invitationCount: event.invitation_count,
    testedCount: event.tested_count,
  };
}

const USHER_VIEWS: View[] = ["qr-verify", "profile", "settings"];

export default function DashboardApp({ user: initialUser }: { user: PublicUser }) {
  const [user, setUser] = useState(initialUser);
  const isMobile = useIsMobile();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { language, resolvedTheme, setLanguage, setTheme, t } = useAppPreferences();

  const allowedViews = user.role === "usher" ? USHER_VIEWS : VALID_VIEWS;
  const defaultView: View = user.role === "usher" ? "qr-verify" : "dashboard";
  const requestedView = searchParams.get("view");
  const requestedSendEventId = searchParams.get("event");
  const initialView: View = allowedViews.includes(requestedView as View)
    ? (requestedView as View)
    : defaultView;

  const [selectedView, setView] = useState<View>(initialView);
  const view = allowedViews.includes(selectedView) ? selectedView : defaultView;
  const [guestEventId, setGuestEventId] = useState<string | null>(null);
  const [sendEventId, setSendEventId] = useState<string | null>(null);

  const [events, setEvents] = useState<Event[]>([]);
  const [newlyCreatedEventId, setNewlyCreatedEventId] = useState<string | null>(null);

  const [loadingEvents, setLoadingEvents] = useState(true);
  const [hasLoadedEvents, setHasLoadedEvents] = useState(false);
  const loadedEventsRef = useRef(false);
  const eventsRequestRef = useRef<AbortController | null>(null);

  const [eventsError, setEventsError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const navigateToView = useCallback((nextView: View, eventId?: string) => {
    if (!allowedViews.includes(nextView)) return;
    setView(nextView);
    setMobileMenuOpen(false);

    const params = new URLSearchParams(searchParams.toString());
    params.set("view", nextView);
    if (eventId) params.set("event", eventId);
    if (nextView !== "cards") params.delete("section");
    if (nextView !== "qr-verify") params.delete("qrTab");
    router.push(`/dashboard?${params.toString()}`, { scroll: false });
  }, [allowedViews, router, searchParams]);

  const loadEvents = useCallback(async () => {
    eventsRequestRef.current?.abort();
    const controller = new AbortController();
    eventsRequestRef.current = controller;
    try {
      if (!loadedEventsRef.current) setLoadingEvents(true);
      setEventsError(null);

      const response = await fetch("/api/events", {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? data.detail ?? "Failed to load events.");
      }

      const apiEvents = data as ApiEvent[];
      const counters = ["guest_count", "invitation_count", "sent_count", "tested_count", "rsvp_count", "checked_in_count"] as const;
      if (!Array.isArray(data) || apiEvents.some((event) => counters.some((key) => !Number.isInteger(event[key]) || event[key] < 0))) {
        throw new Error("Event statistics are unavailable. Please try again.");
      }
      if (controller.signal.aborted) return;

      setEvents(apiEvents.map(convertApiEvent));
      loadedEventsRef.current = true;
      setHasLoadedEvents(true);
    } catch (error) {
      if (controller.signal.aborted) return;
      setEventsError(
        error instanceof Error ? error.message : "Unable to load events.",
      );
    } finally {
      if (eventsRequestRef.current === controller) {
        eventsRequestRef.current = null;
        setLoadingEvents(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void loadEvents(); });
    return () => { active = false; };
  }, [loadEvents, view]);

  useEffect(() => {
    const refreshVisible = () => {
      if (!document.hidden) void loadEvents();
    };
    const refreshAfterWrite = () => { void loadEvents(); };
    window.addEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    const interval = window.setInterval(() => {
      if (!eventsRequestRef.current && (view === "dashboard" || view === "events")) refreshVisible();
    }, 15_000);
    return () => {
      window.removeEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
      window.clearInterval(interval);
    };
  }, [loadEvents, view]);

  useEffect(() => () => { eventsRequestRef.current?.abort(); }, []);

  useEffect(() => {
    const nextView = (searchParams.get("view") ?? defaultView) as View;
    queueMicrotask(() => setView(allowedViews.includes(nextView) ? nextView : defaultView));
  }, [searchParams, allowedViews, defaultView]);

  useEffect(() => {
    const navigate = (event: globalThis.Event) => {
      const nextView = (event as CustomEvent<View>).detail;
      if (allowedViews.includes(nextView)) {
        navigateToView(nextView);
      }
    };

    window.addEventListener("dashboard:navigate", navigate);
    return () => window.removeEventListener("dashboard:navigate", navigate);
  }, [allowedViews, navigateToView]);

  const addEvent = useCallback((event: Event) => {
    setEvents((current) => [event, ...current]);
    setNewlyCreatedEventId(event.id);
    navigateToView("guests", event.id);
  }, [navigateToView]);

  const removeEvent = useCallback((eventId: string) => {
    setEvents((current) => current.filter((event) => event.id !== eventId));
  }, []);

  return (
    <div className={`${shellStyles.appShell} dashboard-app`}>
      {!isMobile && (
        <Sidebar
          active={view}
          setView={navigateToView}
          user={user}
          language={language}
          collapsed={sidebarCollapsed}
        />
      )}

      {isMobile && mobileMenuOpen && (
        <>
          <button
            type="button"
            className={shellStyles.mobileShade}
            aria-label={language === "sw" ? "Funga urambazaji" : "Close navigation"}
            onClick={() => setMobileMenuOpen(false)}
          />
          <Sidebar
            active={view}
            setView={navigateToView}
            user={user}
            language={language}
            mobile
            onNavigate={() => setMobileMenuOpen(false)}
          />
        </>
      )}

      <div className={shellStyles.mainColumn}>
        <Header
          view={view}
          user={user}
          language={language}
          theme={resolvedTheme}
          onLanguageChange={setLanguage}
          onThemeChange={setTheme}
          onOpenMenu={isMobile ? () => setMobileMenuOpen(true) : undefined}
          collapsed={sidebarCollapsed}
          onToggleSidebar={!isMobile ? () => setSidebarCollapsed((value) => !value) : undefined}
          onNavigate={navigateToView}
        />

        <main className={shellStyles.workspaceMain}>
          {loadingEvents && (
            <div
              role="status"
              aria-busy="true"
              style={{
                padding: "20px 0",
                color: "var(--accent-text)",
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <ApexLoader variant="inline" size={32} />
              {t(language, "dashboard", "loadingEvents")}
            </div>
          )}

          {eventsError && (
            <div
              role="alert"
              style={{
                padding: "20px 0",
                color: "#ff6b6b",
              }}
            >
              {eventsError}
            </div>
          )}

          {!loadingEvents && (hasLoadedEvents || !eventsError) && view === "dashboard" && (
            <DashboardView events={events} setView={navigateToView} userName={user.full_name} />
          )}

          {!loadingEvents && (hasLoadedEvents || !eventsError) && view === "events" && (
            <EventsView
              events={events}
              setView={navigateToView}
              onViewGuests={(eventId) => {
                setGuestEventId(eventId);
                navigateToView("guests", eventId);
              }}
              onSendEvent={(eventId) => {
                setSendEventId(eventId);
                navigateToView("send", eventId);
              }}
              onDeleted={removeEvent}
            />
          )}

          {!loadingEvents && (hasLoadedEvents || !eventsError) && view === "templates" && (
            <TemplatesView />
          )}

          {!loadingEvents && (hasLoadedEvents || !eventsError) && view === "cards" && (
            <CardManagementView events={events} initialEventId={searchParams.get("event")} initialGuestId={searchParams.get("guest")} initialTemplateId={searchParams.get("template")} initialTab={searchParams.get("section")} />
          )}

          {view === "create-event" && <CreateEventView onCreated={addEvent} />}

          {view === "guests" && (
            <GuestListView events={events} initialEventId={requestedView === "guests" ? searchParams.get("event") ?? guestEventId : guestEventId} newlyCreated={newlyCreatedEventId !== null && newlyCreatedEventId === searchParams.get("event")} />
          )}

          {view === "send" && <SendInvitesView events={events} initialEventId={requestedView === "send" ? requestedSendEventId ?? sendEventId : sendEventId} />}

          {view === "qr-verify" && <QRVerifyView events={events} initialEventId={searchParams.get("event")} initialTab={searchParams.get("qrTab")} canManageUshers={user.role !== "usher"} />}

          {view === "wallet" && <WalletView />}

          {view === "contributions" && <ContributionsView events={events} />}

          {view === "profile" && <ProfileView user={user} onUpdated={setUser} />}

          {view === "settings" && <AccountSettingsView user={user} />}
        </main>
        <footer className={shellStyles.appFooter}>
          <span>© {new Date().getFullYear()} ApexKadi</span>
          <span>{language === "sw" ? "Usimamizi wa matukio kwa urahisi." : "Your events, thoughtfully managed."}</span>
        </footer>
      </div>

      {isMobile && (
        <BottomNav active={view} setView={navigateToView} language={language} role={user.role} />
      )}
    </div>
  );
}
