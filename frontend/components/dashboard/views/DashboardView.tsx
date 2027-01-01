import {
  ArrowRight,
  CalendarDays,
  CreditCard,
  MapPin,
  Plus,
  ScanQrCode,
  Send,
  UsersRound,
  Wallet,
} from "lucide-react";
import type { Event, View } from "../types";
import { useAppPreferences } from "../../AppPreferencesProvider";
import { Badge } from "../ui";
import { CategoryIcon, categoryIconTone, categorySurface } from "../category";
import { useWalletBalance } from "../useWalletBalance";
import styles from "./DashboardOverview.module.css";

function formatEventDate(value: string, language: "en" | "sw") {
  const date = new Date(value + "T12:00:00");
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language === "sw" ? "sw-TZ" : "en-TZ", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function getNextEvent(events: Event[]) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return [...events]
    .filter((event) => event.status !== "Completed")
    .sort((left, right) => left.date.localeCompare(right.date))
    .find((event) => {
      const date = new Date(event.date + "T12:00:00");
      return Number.isNaN(date.getTime()) || date >= today;
    }) ?? null;
}

export function DashboardView({
  events,
  setView,
  userName,
}: {
  events: Event[];
  setView: (view: View, eventId?: string) => void;
  userName: string;
}) {
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const wallet = useWalletBalance();
  const nextEvent = getNextEvent(events);
  const totalSent = events.reduce((sum, event) => sum + event.sentCount, 0);
  const acceptedRsvps = events.reduce((sum, event) => sum + event.rsvpCount, 0);
  const totalGuests = events.reduce((sum, event) => sum + event.guestCount, 0);
  const totalCheckedIn = events.reduce((sum, event) => sum + event.checkedInCount, 0);
  const activeEvents = events.filter((event) => event.status === "Active").length;
  const percentage = (value: number, total: number) => total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  const acceptedRate = percentage(acceptedRsvps, totalGuests);
  const checkedInRate = percentage(totalCheckedIn, totalGuests);
  const walletDisplay = wallet.balance === null ? "—" : "TZS " + wallet.balance.toLocaleString(sw ? "sw-TZ" : "en-TZ");
  const copy = sw ? {
    dateLabel: "Usimamizi wa matukio", welcome: "Karibu tena",
    subtitle: "Huu hapa muhtasari wa matukio yako.", create: "Tengeneza tukio",
    totalEvents: "Jumla ya matukio", active: "yanayoendelea",
    invitationsSent: "Mialiko iliyotumwa", acrossEvents: "Katika matukio yote",
    acceptedRsvps: "RSVP zilizokubaliwa", acceptanceRate: "kiwango cha kukubali",
    checkedIn: "Walioingia", arrivalRate: "ya wageni wameingia",
    nextEvent: "Tukio lijalo", manageEvent: "Simamia tukio", date: "Tarehe",
    venue: "Mahali", acceptedProgress: "RSVP zilizokubaliwa",
    recentEvents: "Matukio ya karibuni", allEvents: "Simamia matukio yote",
    event: "Tukio", guests: "Wageni", status: "Hali",
    noEvents: "Bado hujatengeneza tukio.", noEventsHint: "Anza kwa kuunda tukio lako la kwanza.",
    wallet: "Salio la mkoba", availableBalance: "Salio linalopatikana",
    topUp: "Ongeza salio", quickActions: "Vitendo vya haraka",
    addGuests: "Ongeza wageni", createCards: "Tengeneza kadi",
    sendInvites: "Tuma mialiko", verifyGuests: "Hakiki QR",
    rsvpOverview: "Muhtasari wa RSVP", acceptedOfGuests: "Wageni waliokubali kati ya wote",
    openWorkspace: "Fungua nafasi ya tukio", noUpcoming: "Hakuna tukio lijalo",
    noUpcomingHint: "Tengeneza tukio ili uanze kusimamia mialiko na wageni.",
  } : {
    dateLabel: "Your event workspace", welcome: "Welcome back",
    subtitle: "Here’s what’s happening with your events.", create: "Create event",
    totalEvents: "Total events", active: "active",
    invitationsSent: "Invitations sent", acrossEvents: "Across all events",
    acceptedRsvps: "Accepted RSVPs", acceptanceRate: "acceptance rate",
    checkedIn: "Guest check-ins", arrivalRate: "of guests checked in",
    nextEvent: "Your next event", manageEvent: "Manage event", date: "Date",
    venue: "Venue", acceptedProgress: "Accepted RSVPs",
    recentEvents: "Recent events", allEvents: "Manage all events",
    event: "Event", guests: "Guests", status: "Status",
    noEvents: "You haven’t created an event yet.", noEventsHint: "Start by creating your first event.",
    wallet: "Wallet balance", availableBalance: "Available balance",
    topUp: "Top up wallet", quickActions: "Quick actions",
    addGuests: "Add guests", createCards: "Create cards",
    sendInvites: "Send invites", verifyGuests: "QR verification",
    rsvpOverview: "RSVP overview", acceptedOfGuests: "Guests who accepted from the full guest list",
    openWorkspace: "Open event workspace", noUpcoming: "No upcoming event yet",
    noUpcomingHint: "Create an event to start managing invitations and guests.",
  };

  const stats = [
    { label: copy.totalEvents, value: events.length, note: activeEvents + " " + copy.active, icon: CalendarDays, tone: "navy" },
    { label: copy.invitationsSent, value: totalSent.toLocaleString(), note: copy.acrossEvents, icon: Send, tone: "gold" },
    { label: copy.acceptedRsvps, value: acceptedRsvps.toLocaleString(), note: acceptedRate + "% " + copy.acceptanceRate, icon: UsersRound, tone: "green" },
    { label: copy.checkedIn, value: totalCheckedIn.toLocaleString(), note: checkedInRate + "% " + copy.arrivalRate, icon: ScanQrCode, tone: "blue" },
  ] as const;

  return (
    <div className={styles.overview}>
      <header className={styles.pageHeading}>
        <div>
          <p className={styles.eyebrow}><CalendarDays size={14} aria-hidden="true" />{copy.dateLabel}</p>
          <h1>{copy.welcome}, {userName.split(/\s+/)[0] || (sw ? "tena" : "again")}</h1>
          <p className={styles.pageSubtitle}>{copy.subtitle}</p>
        </div>
        <button type="button" className={styles.primaryButton} onClick={() => setView("create-event")}>
          <Plus size={17} aria-hidden="true" />{copy.create}
        </button>
      </header>

      <section className={styles.statsGrid} aria-label={sw ? "Takwimu za matukio" : "Event statistics"}>
        {stats.map(({ label, value, note, icon: StatIcon, tone }) => (
          <article className={styles.statCard} key={label}>
            <div className={styles.statTop}>
              <span>{label}</span>
              <span className={styles.statIcon + " " + styles["statIcon" + tone[0].toUpperCase() + tone.slice(1)]}>
                <StatIcon size={18} strokeWidth={1.8} aria-hidden="true" />
              </span>
            </div>
            <strong className={styles.statValue}>{value}</strong>
            <span className={styles.statNote}>{note}</span>
          </article>
        ))}
      </section>

      <div className={styles.dashboardGrid}>
        <div className={styles.mainStack}>
          {nextEvent ? (
            <section className={styles.nextEvent}>
              <div className={styles.nextEventHeader}>
                <span>{copy.nextEvent}</span><Badge status={nextEvent.status} />
              </div>
              <div className={styles.nextEventBody}>
                <span className={styles.nextEventCategory} style={{ background: categorySurface(nextEvent.category), color: categoryIconTone(nextEvent.category) }}>
                  <CategoryIcon category={nextEvent.category} size={20} />
                </span>
                <div className={styles.nextEventDetails}>
                  <h2>{nextEvent.title}</h2>
                  <div className={styles.eventMeta}>
                    <span><CalendarDays size={15} aria-hidden="true" />{formatEventDate(nextEvent.date, language)}</span>
                    {nextEvent.venue && <span><MapPin size={15} aria-hidden="true" />{nextEvent.venue}</span>}
                  </div>
                </div>
              </div>
              <div className={styles.nextEventBottom}>
                <div className={styles.readiness}>
                  <div className={styles.progressLabel}><span>{copy.acceptedProgress}</span><strong>{nextEvent.rsvpCount} / {nextEvent.guestCount}</strong></div>
                  <div className={styles.progressTrack} role="progressbar" aria-label={copy.acceptedProgress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage(nextEvent.rsvpCount, nextEvent.guestCount)}>
                    <span style={{ width: percentage(nextEvent.rsvpCount, nextEvent.guestCount) + "%" }} />
                  </div>
                </div>
                <button type="button" className={styles.nextEventButton} onClick={() => setView("cards", nextEvent.id)}>
                  {copy.manageEvent}<ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </section>
          ) : (
            <section className={styles.nextEventEmpty}>
              <span className={styles.emptyIcon}><CalendarDays size={21} aria-hidden="true" /></span>
              <div><h2>{copy.noUpcoming}</h2><p>{copy.noUpcomingHint}</p></div>
              <button type="button" className={styles.nextEventButton} onClick={() => setView("create-event")}>
                {copy.create}<ArrowRight size={15} aria-hidden="true" />
              </button>
            </section>
          )}

          <section className={styles.panel}>
            <div className={styles.panelHeading}>
              <div><h2>{copy.recentEvents}</h2><p>{sw ? "Matukio yako na maendeleo ya RSVP." : "Your events and RSVP progress."}</p></div>
              <button type="button" className={styles.linkButton} onClick={() => setView("events")}>{copy.allEvents}<ArrowRight size={14} aria-hidden="true" /></button>
            </div>
            {events.length === 0 ? (
              <div className={styles.tableEmpty}>
                <p>{copy.noEvents}</p><span>{copy.noEventsHint}</span>
                <button type="button" className={styles.primaryButton} onClick={() => setView("create-event")}><Plus size={16} aria-hidden="true" />{copy.create}</button>
              </div>
            ) : (
              <div className={styles.tableScroller}>
                <table className={styles.eventsTable}>
                  <thead><tr><th>{copy.event}</th><th>{copy.date}</th><th>{copy.guests} / RSVP</th><th>{copy.status}</th><th><span className={styles.visuallyHidden}>{sw ? "Fungua" : "Open"}</span></th></tr></thead>
                  <tbody>
                    {[...events].sort((left, right) => right.date.localeCompare(left.date)).slice(0, 5).map((event) => (
                      <tr key={event.id}>
                        <td>
                          <button type="button" className={styles.eventCell} onClick={() => setView("cards", event.id)}>
                            <span className={styles.eventIcon} style={{ background: categorySurface(event.category), color: categoryIconTone(event.category) }}><CategoryIcon category={event.category} size={18} /></span>
                            <span className={styles.eventName}><strong>{event.title}</strong><small>{event.category}</small></span>
                          </button>
                        </td>
                        <td>{formatEventDate(event.date, language)}</td>
                        <td><span className={styles.rsvpCell}>{event.guestCount}<span>{event.rsvpCount}/{event.guestCount}</span></span></td>
                        <td><Badge status={event.status} /></td>
                        <td><button type="button" className={styles.rowAction} aria-label={copy.openWorkspace + ": " + event.title} onClick={() => setView("cards", event.id)}><ArrowRight size={16} aria-hidden="true" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {nextEvent && (
            <section className={styles.panel}>
              <div className={styles.panelHeading}>
                <div><h2>{sw ? "Maandalizi ya tukio" : "Event readiness"}</h2><p>{nextEvent.title}</p></div>
                <button type="button" className={styles.linkButton} onClick={() => setView("cards", nextEvent.id)}>{copy.openWorkspace}<ArrowRight size={14} aria-hidden="true" /></button>
              </div>
              <div className={styles.readinessRows}>
                <div><span>{sw ? "Kadi zilizotengenezwa" : "Personalized cards"}</span><strong>{nextEvent.invitationCount} / {nextEvent.guestCount}</strong><div className={styles.progressTrack}><span style={{ width: percentage(nextEvent.invitationCount, nextEvent.guestCount) + "%" }} /></div></div>
                <div><span>{sw ? "Mialiko iliyotumwa" : "Invitations sent"}</span><strong>{nextEvent.sentCount} / {nextEvent.guestCount}</strong><div className={styles.progressTrack}><span style={{ width: percentage(nextEvent.sentCount, nextEvent.guestCount) + "%" }} /></div></div>
              </div>
            </section>
          )}
        </div>

        <aside className={styles.sideStack}>
          <section className={styles.panel + " " + styles.walletPanel}>
            <div className={styles.walletLabel}><span>{copy.wallet}</span><Wallet size={17} aria-hidden="true" /></div>
            <strong className={styles.walletBalance}>{walletDisplay}</strong>
            <span className={styles.walletHint}>{copy.availableBalance}</span>
            {wallet.error && <p className={styles.walletError} role="alert">{wallet.error}</p>}
            <button type="button" className={styles.secondaryButton} onClick={() => setView("wallet")}><Plus size={15} aria-hidden="true" />{copy.topUp}</button>
          </section>

          <section className={styles.panel}>
            <div className={styles.panelHeading}><h2>{copy.quickActions}</h2></div>
            <div className={styles.quickGrid}>
              {[
                { label: copy.addGuests, view: "guests" as View, icon: UsersRound },
                { label: copy.createCards, view: "cards" as View, icon: CreditCard },
                { label: copy.sendInvites, view: "send" as View, icon: Send },
                { label: copy.verifyGuests, view: "qr-verify" as View, icon: ScanQrCode },
              ].map(({ label, view, icon: ActionIcon }) => (
                <button type="button" className={styles.quickAction} key={view} onClick={() => setView(view, nextEvent?.id)}>
                  <ActionIcon size={17} aria-hidden="true" />{label}
                </button>
              ))}
            </div>
          </section>

          <section className={styles.panel}>
            <div className={styles.panelHeading}>
              <div><h2>{copy.rsvpOverview}</h2><p>{sw ? "Matukio yote" : "All events"}</p></div>
              <button type="button" className={styles.linkButton} onClick={() => setView("cards", nextEvent?.id)}>{sw ? "Maelezo" : "Details"}</button>
            </div>
            <div className={styles.rsvpSummary}>
              <div className={styles.rsvpRing} style={{ "--accepted": acceptedRate + "%" } as React.CSSProperties}>
                <span><strong>{acceptedRate}%</strong><small>{sw ? "wamekubali" : "accepted"}</small></span>
              </div>
              <div className={styles.rsvpLegend}>
                <div><span><i className={styles.acceptedDot} />{copy.acceptedRsvps}</span><strong>{acceptedRsvps}</strong></div>
                <div><span><i className={styles.guestDot} />{copy.guests}</span><strong>{totalGuests}</strong></div>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
