"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  CreditCard,
  MapPin,
  Plus,
  Send,
  Trash2,
  UsersRound,
} from "lucide-react";
import { deleteEvent } from "@/lib/data";
import type { Event, View } from "../types";
import { Badge } from "../ui";
import { CategoryIcon, categoryIconTone, categorySurface } from "../category";
import { SearchInput } from "../SearchInput";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import styles from "./EventsView.module.css";

type EventFilter = "All" | "Active" | "Draft" | "Completed";

function formatEventDate(value: string, language: "en" | "sw") {
  const date = new Date(value + "T12:00:00");
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(language === "sw" ? "sw-TZ" : "en-TZ", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function EventsView({
  events,
  setView,
  onViewGuests,
  onSendEvent,
  onDeleted,
}: {
  events: Event[];
  setView: (view: View) => void;
  onViewGuests: (eventId: string) => void;
  onSendEvent: (eventId: string) => void;
  onDeleted: (eventId: string) => void;
}) {
  const router = useRouter();
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const [filter, setFilter] = useState<EventFilter>("All");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const copy = sw ? {
    title: "Matukio yangu", subtitle: "Tazama na simamia matukio yako.",
    create: "Tengeneza tukio", search: "Tafuta tukio", searchLabel: "Tafuta matukio",
    all: "Yote", active: "Yanayoendelea", draft: "Rasimu", completed: "Yaliyokamilika",
    guests: "Wageni", sent: "Yametumwa", rsvps: "RSVP zilizokubaliwa",
    viewGuests: "Orodha ya wageni", send: "Tuma mialiko", cards: "Simamia kadi",
    delete: "Futa tukio", confirm: "Una uhakika unataka kufuta tukio hili? Hatua hii haiwezi kutenduliwa.",
    createTitle: "Tengeneza tukio jipya", createHint: "Anza na harusi, siku ya kuzaliwa, mahafali na mengine.",
    empty: "Hakuna matukio yanayolingana na utafutaji huu.", status: { Active: "Linaendelea", Draft: "Rasimu", Completed: "Limekamilika" },
  } : {
    title: "My events", subtitle: "View and manage your event workspace.",
    create: "Create event", search: "Search events", searchLabel: "Search events",
    all: "All", active: "Active", draft: "Draft", completed: "Completed",
    guests: "Guests", sent: "Sent", rsvps: "Accepted RSVPs",
    viewGuests: "Guest list", send: "Send invites", cards: "Manage cards",
    delete: "Delete event", confirm: "Are you sure you want to delete this event? This cannot be undone.",
    createTitle: "Create a new event", createHint: "Start with a wedding, birthday, graduation, and more.",
    empty: "No events match this search.", status: { Active: "Active", Draft: "Draft", Completed: "Completed" },
  };
  const filters: { value: EventFilter; label: string }[] = [
    { value: "All", label: copy.all },
    { value: "Active", label: copy.active },
    { value: "Draft", label: copy.draft },
    { value: "Completed", label: copy.completed },
  ];
  const filtered = useMemo(() => events.filter((event) => {
    const matchesStatus = filter === "All" || event.status === filter;
    const term = query.trim().toLocaleLowerCase();
    const matchesSearch = !term || [event.title, event.category, event.venue].some((value) => value.toLocaleLowerCase().includes(term));
    return matchesStatus && matchesSearch;
  }), [events, filter, query]);

  const handleDelete = async (event: Event) => {
    if (!window.confirm(copy.confirm + "\n\n" + event.title)) return;
    setError("");
    try {
      await deleteEvent(event.id);
      onDeleted(event.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : (sw ? "Tukio halikufutika. Jaribu tena." : "The event could not be deleted. Please try again."));
    }
  };

  return (
    <div className={styles.eventsPage}>
      <header className={styles.pageHeading}>
        <div><h1>{copy.title}</h1><p>{copy.subtitle}</p></div>
        <button type="button" className={styles.createButton} onClick={() => setView("create-event")}><Plus size={17} aria-hidden="true" />{copy.create}</button>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label={sw ? "Chuja matukio" : "Filter events"}>
          {filters.map((item) => (
            <button key={item.value} type="button" aria-pressed={filter === item.value} className={filter === item.value ? styles.filterActive : ""} onClick={() => setFilter(item.value)}>{item.label}</button>
          ))}
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder={copy.search} ariaLabel={copy.searchLabel} className={styles.search} />
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {filtered.length === 0 ? (
        <div className={styles.emptyState}><CalendarDays size={28} aria-hidden="true" /><strong>{copy.empty}</strong><button type="button" className={styles.createButton} onClick={() => setView("create-event")}><Plus size={16} aria-hidden="true" />{copy.create}</button></div>
      ) : (
        <div className={styles.eventGrid}>
          {filtered.map((event) => (
            <article className={styles.eventCard} key={event.id}>
              <div className={styles.eventCardHeader} style={{ background: categorySurface(event.category), color: categoryIconTone(event.category) }}>
                <span className={styles.categoryIcon}><CategoryIcon category={event.category} size={25} /></span>
                <Badge status={event.status} label={copy.status[event.status]} />
              </div>
              <div className={styles.eventCardBody}>
                <button type="button" className={styles.eventTitle} onClick={() => router.push("/events/" + event.id)}>{event.title}<ArrowRight size={16} aria-hidden="true" /></button>
                <p className={styles.eventSubline}>{event.category}<span aria-hidden="true">·</span><CalendarDays size={13} aria-hidden="true" />{formatEventDate(event.date, language)}</p>
                {event.venue && <p className={styles.venue}><MapPin size={14} aria-hidden="true" />{event.venue}</p>}
                <div className={styles.eventStats}>
                  {[
                    { label: copy.guests, value: event.guestCount },
                    { label: copy.sent, value: event.sentCount },
                    { label: copy.rsvps, value: event.rsvpCount },
                  ].map((stat) => <div key={stat.label}><strong>{stat.value}</strong><span>{stat.label}</span></div>)}
                </div>
                <div className={styles.eventActions}>
                  <button type="button" className={styles.actionPrimary} onClick={() => onViewGuests(event.id)}><UsersRound size={15} aria-hidden="true" />{copy.viewGuests}</button>
                  <button type="button" className={styles.actionSecondary} onClick={() => onSendEvent(event.id)}><Send size={15} aria-hidden="true" />{copy.send}</button>
                  <button type="button" className={styles.actionSecondary} onClick={() => router.push("/events/" + event.id)}><CreditCard size={15} aria-hidden="true" />{copy.cards}</button>
                  <button type="button" className={styles.actionDelete} onClick={() => void handleDelete(event)} aria-label={copy.delete + ": " + event.title}><Trash2 size={15} aria-hidden="true" /><span>{copy.delete}</span></button>
                </div>
              </div>
            </article>
          ))}
          <button type="button" className={styles.createCard} onClick={() => setView("create-event")}>
            <span><Plus size={22} aria-hidden="true" /></span><strong>{copy.createTitle}</strong><small>{copy.createHint}</small>
          </button>
        </div>
      )}
    </div>
  );
}
