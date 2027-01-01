import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  createGuest,
  createGuests,
  deleteGuest,
  getGuests,
  logAction,
  updateGuest,
  updateGuestRsvp,
  type Guest,
} from "@/lib/data";
import { parseGuestImportFile, prepareGuestImport } from "@/lib/guest-import";
import GuestDialog from "@/components/GuestDialog";
import type { Event as DashboardEvent } from "../types";
import { CalendarDays, MoreHorizontal, Trash2, Upload, UserRoundPlus, Wand2 } from "lucide-react";
import { ApexLoader } from "@/components/ApexLoader";
import { SearchInput } from "../SearchInput";
import { useLoader } from "@/components/LoaderProvider";
import GuestRsvpControl from "@/components/GuestRsvpControl";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { translate } from "@/lib/i18n";
import { DASHBOARD_DATA_CHANGED } from "@/lib/dashboard-updates";
import styles from "./GuestListView.module.css";

function fillGuestText(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{${key}}`, String(value)), template);
}

export function GuestListView({
  events,
  initialEventId,
  initialFilter = "all",
  rsvpOnly = false,
  showEventContext = true,
  newlyCreated = false,
}: {
  events: DashboardEvent[];
  initialEventId?: string | null;
  initialFilter?: string;
  rsvpOnly?: boolean;
  showEventContext?: boolean;
  newlyCreated?: boolean;
}) {
  const { showSuccess } = useLoader();
  const { language } = useAppPreferences();
  const rsvpText = (key: string) => translate(language, "rsvp", key);
  const gt = (key: string) => translate(language, "guestManagement", key);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  // The route is the source of truth for the requested event. The dashboard's
  // event list can still be refreshing after event creation; waiting for that
  // list before selecting the route ID can leave this view fetching the wrong
  // event (or no event at all).
  const [selectedEventId, setSelectedEventId] = useState(
    initialEventId || events[0]?.id || "",
  );
  const [guests, setGuests] = useState<Guest[]>([]);
  const guestsRef = useRef(guests);
  guestsRef.current = guests;
  const selectedEventIdRef = useRef(selectedEventId);
  const previousInitialEventId = useRef(initialEventId);
  const loadVersion = useRef(0);
  const guestRequestRef = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const importInFlight = useRef(false);
  const [loadingGuests, setLoadingGuests] = useState(false);
  const loadingGuestsRef = useRef(false);
  const [guestError, setGuestError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(initialFilter);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editGuest, setEditGuest] = useState<Guest | null>(null);
  const [rsvpSavingIds, setRsvpSavingIds] = useState<Set<string>>(new Set());
  const [rsvpErrors, setRsvpErrors] = useState<Record<string, string>>({});
  const [highlightedRsvpIds, setHighlightedRsvpIds] = useState<Set<string>>(new Set());
  const rsvpHighlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [importMessageIsError, setImportMessageIsError] = useState(false);

  const selectedEvent = events.find((event) => event.id === selectedEventId);

  const selectEvent = useCallback((eventId: string) => {
    selectedEventIdRef.current = eventId;
    loadVersion.current += 1;
    guestRequestRef.current?.abort();
    guestRequestRef.current = null;
    setSelectedEventId(eventId);
    setGuests([]);
    loadingGuestsRef.current = Boolean(eventId);
    setLoadingGuests(Boolean(eventId));
    setGuestError(null);
    setImportMessage("");
    setImportMessageIsError(false);
    setDialogOpen(false);
    setEditGuest(null);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      loadVersion.current += 1;
      guestRequestRef.current?.abort();
      guestRequestRef.current = null;
    };
  }, []);

  const loadGuests = useCallback(async (eventId = selectedEventId, silent = false) => {
    if (!mounted.current || selectedEventIdRef.current !== eventId) return;
    // A background refresh must not supersede the request that owns the
    // initial loading state; otherwise a slow refresh can leave the page
    // showing its spinner after the first request has already completed.
    if (silent && loadingGuestsRef.current) return;
    const version = ++loadVersion.current;
    if (!eventId) {
      setGuests([]);
      loadingGuestsRef.current = false;
      setLoadingGuests(false);
      return;
    }

    guestRequestRef.current?.abort();
    const controller = new AbortController();
    guestRequestRef.current = controller;

    try {
      if (!silent) {
        loadingGuestsRef.current = true;
        setLoadingGuests(true);
        setGuestError(null);
      }
      const nextGuests = await getGuests(eventId, controller.signal);
      if (!mounted.current || controller.signal.aborted || version !== loadVersion.current || selectedEventIdRef.current !== eventId) return;
      const changedIds = new Set(nextGuests.filter((guest) => {
        const previous = guestsRef.current.find((item) => item.id === guest.id);
        return previous && previous.rsvp_status !== guest.rsvp_status;
      }).map((guest) => guest.id));
      if (changedIds.size) {
        setHighlightedRsvpIds(changedIds);
        if (rsvpHighlightTimer.current) clearTimeout(rsvpHighlightTimer.current);
        rsvpHighlightTimer.current = setTimeout(() => setHighlightedRsvpIds(new Set()), 1500);
      }
      setGuests(nextGuests);
    } catch (error) {
      if (!mounted.current || controller.signal.aborted || version !== loadVersion.current || selectedEventIdRef.current !== eventId) return;
      if (!silent) setGuestError(error instanceof Error ? error.message : "Unable to load guests.");
    } finally {
      if (guestRequestRef.current === controller) {
        guestRequestRef.current = null;
      }
      if (mounted.current && !controller.signal.aborted && version === loadVersion.current && selectedEventIdRef.current === eventId) {
        loadingGuestsRef.current = false;
        setLoadingGuests(false);
      }
    }
  }, [selectedEventId]);

  useEffect(() => {
    queueMicrotask(() => {
      const requestedEventChanged = previousInitialEventId.current !== initialEventId;
      previousInitialEventId.current = initialEventId;
      if (requestedEventChanged && initialEventId) {
        if (selectedEventIdRef.current !== initialEventId) {
          selectEvent(initialEventId);
        } else {
          // A route transition can request the ID already held in component
          // state. Still start a fresh load in that case; setting the same
          // state value would not rerun the data effect.
          void loadGuests(initialEventId);
        }
        return;
      }
      if (initialEventId) return;
      if (events.some((event) => event.id === selectedEventIdRef.current)) return;
      selectEvent(events[0]?.id ?? "");
    });
  }, [events, initialEventId, loadGuests, selectEvent]);

  useEffect(() => {
    void loadGuests();
  }, [loadGuests]);

  useEffect(() => {
    if (!selectedEventId) return;
    const refreshAfterWrite = () => {
      if (document.visibilityState === "visible") void loadGuests(selectedEventId, true);
    };
    window.addEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
    return () => window.removeEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
  }, [loadGuests, selectedEventId]);

  useEffect(() => () => {
    if (rsvpHighlightTimer.current) clearTimeout(rsvpHighlightTimer.current);
  }, []);

  useEffect(() => {
    if (dialogOpen || !selectedEventId) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible" && !dialogOpen) void loadGuests(selectedEventId, true);
    };
    const interval = window.setInterval(refreshIfVisible, 30_000);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("focus", refreshIfVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("focus", refreshIfVisible);
    };
  }, [dialogOpen, loadGuests, selectedEventId]);

  const filteredGuests = useMemo(() => {
    const text = query.trim().toLowerCase();

    return guests.filter((guest) => {
      const matchesSearch =
        !text ||
        guest.full_name.toLowerCase().includes(text) ||
        guest.phone?.includes(text) ||
        guest.email?.toLowerCase().includes(text);
      const matchesFilter = filter === "all" || guest.rsvp_status === filter;

      return matchesSearch && matchesFilter;
    });
  }, [filter, guests, query]);

  const filterTabs = [
    { value: "all", label: rsvpText("filterAll") },
    { value: "accepted", label: rsvpText("filterAccepted") },
    { value: "declined", label: rsvpText("filterDeclined") },
    { value: "pending", label: rsvpText("filterPending") },
  ];

  const guestInitials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const invitationLabel = (status?: string) => {
    if (!status || ["not_sent", "not sent", "not_invited"].includes(status.toLowerCase())) return gt("notInvited");
    return status.replaceAll("_", " ");
  };
  const invitationTone = (status?: string) => {
    const normalized = status?.toLowerCase();
    if (normalized === "sent" || normalized === "delivered") return "badge--info";
    if (normalized === "failed") return "badge--danger";
    if (normalized === "draft") return "badge--muted";
    return "badge--amber";
  };

  const saveGuest = async (form: Partial<Guest>, options?: { keepOpen?: boolean }) => {
    if (!selectedEventId) return;

    if (editGuest) {
      await updateGuest(selectedEventId, editGuest.id, form);
    } else {
      await createGuest(selectedEventId, form);
    }

    if (!options?.keepOpen) {
      setDialogOpen(false);
      setEditGuest(null);
    }
    await loadGuests();
    if (!options?.keepOpen) showSuccess();
  };

  const changeGuestRsvp = async (guest: Guest, rsvpStatus: Guest["rsvp_status"]) => {
    const previous = guestsRef.current.find((item) => item.id === guest.id);
    if (!previous) return;
    setRsvpSavingIds((current) => new Set(current).add(guest.id));
    setRsvpErrors((current) => ({ ...current, [guest.id]: "" }));
    const optimistic = { ...previous, rsvp_status: rsvpStatus, rsvp_source: "manual" as const, rsvp_updated_at: new Date().toISOString() };
    setGuests((current) => current.map((item) => item.id === guest.id ? optimistic : item));
    try {
      const updated = await updateGuestRsvp(selectedEventId, guest.id, rsvpStatus);
      setGuests((current) => current.map((item) => item.id === guest.id ? updated : item));
      setHighlightedRsvpIds((current) => new Set(current).add(guest.id));
      if (rsvpHighlightTimer.current) clearTimeout(rsvpHighlightTimer.current);
      rsvpHighlightTimer.current = setTimeout(() => setHighlightedRsvpIds(new Set()), 1500);
    } catch (failure) {
      setGuests((current) => current.map((item) => item.id === guest.id ? previous : item));
      setRsvpErrors((current) => ({ ...current, [guest.id]: failure instanceof Error ? failure.message : rsvpText("updateError") }));
      throw failure;
    } finally {
      setRsvpSavingIds((current) => { const next = new Set(current); next.delete(guest.id); return next; });
    }
  };

  const removeGuest = async (guest: Guest) => {
    if (!selectedEventId || !confirm(`Remove ${guest.full_name}?`)) return;

    await deleteGuest(selectedEventId, guest.id);
    loadGuests();
  };

  const importGuests = async (file: File | null) => {
    if (!file || !selectedEventId || importInFlight.current) return;
    const eventId = selectedEventId;
    const importInput = importInputRef.current;
    importInFlight.current = true;

    setImporting(true);
    setImportMessage("");
    setImportMessageIsError(false);

    try {
      const importedGuests = await parseGuestImportFile(file);

      if (importedGuests.length === 0) {
        throw new Error("No guest rows found. Include at least a Full Name column.");
      }

      const existingGuests = await getGuests(eventId);
      if (mounted.current && selectedEventIdRef.current === eventId) setGuests(existingGuests);
      const prepared = prepareGuestImport(importedGuests, existingGuests);

      if (prepared.guests.length === 0) {
        if (mounted.current && selectedEventIdRef.current === eventId) {
          setImportMessage(language === "sw"
            ? `Wageni wote kwenye faili hii wapo tayari. Wageni rudufu ${prepared.skipped_count} wameachwa.`
            : `All guests in this file are already in the list. Skipped ${prepared.skipped_count} duplicate guests.`);
        }
        return;
      }

      const created = await createGuests(eventId, prepared.guests);

      if (mounted.current && selectedEventIdRef.current === eventId) {
        setGuests([...existingGuests, ...created]);
        setImportMessage(fillGuestText(gt("imported"), { count: created.length, file: file.name }) +
          (prepared.skipped_count ? fillGuestText(gt("skipped"), { count: prepared.skipped_count }) : ""));
        void loadGuests(eventId);
      }

      void logAction({
        action: "guest.import",
        entityType: "Event",
        entityId: eventId,
        details: `Imported ${created.length} guests from ${file.name}`,
      }).catch(() => {});
    } catch (error) {
      if (mounted.current && selectedEventIdRef.current === eventId) {
        setImportMessageIsError(true);
        setImportMessage(error instanceof Error ? error.message : gt("importError"));
      }
    } finally {
      importInFlight.current = false;
      if (mounted.current) setImporting(false);

      if (importInput) importInput.value = "";
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{gt("eyebrow")}</p>
          <h2>{rsvpOnly ? gt("rsvpTitle") : gt("title")}</h2>
          <p className={styles.subtitle}>{rsvpOnly ? gt("rsvpSubtitle") : gt("subtitle")}</p>
        </div>
        {!rsvpOnly && <div className={styles.headerActions}>
          <input
            ref={importInputRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            className="hidden"
            onChange={(event) => importGuests(event.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            className={styles.importButton}
            disabled={!selectedEventId || importing}
            onClick={() => importInputRef.current?.click()}
          >
            {importing ? <ApexLoader variant="inline" size={22} /> : <Upload size={16} aria-hidden="true" />}
            {importing ? gt("importing") : gt("import")}
          </button>
          <button
            type="button"
            className={`btn-gold ${styles.addButton}`}
            disabled={!selectedEventId || loadingGuests || importing}
            onClick={() => { setEditGuest(null); setDialogOpen(true); }}
          >
            <UserRoundPlus size={16} aria-hidden="true" />
            {gt("addGuest")}
          </button>
        </div>}
      </header>

      {showEventContext && <div className={`card-base ${styles.eventContext}`}>
        <div className={styles.eventIdentity}>
          <span className={styles.eventIcon}><CalendarDays size={19} aria-hidden="true" /></span>
          <div><span>{gt("event")}</span><strong>{selectedEvent?.title || gt("selectEvent")}</strong>
            {selectedEvent && <small>{selectedEvent.category} · {selectedEvent.date}</small>}
          </div>
        </div>
        <label className={styles.eventPicker}>
          <span>{gt("event")}</span>
          <select
            value={selectedEventId}
            onChange={(event) => selectEvent(event.target.value)}
          >
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title}
              </option>
            ))}
          </select>
        </label>
      </div>}

      <div className={`card-base ${styles.listPanel}`}>
        <div className={styles.toolbar}>
          <SearchInput
            className={`guest-list-search ${styles.search}`}
            value={query}
            onChange={setQuery}
            placeholder={gt("search")}
            ariaLabel={gt("search")}
          />
          <div className={styles.filterTabs} role="group" aria-label={gt("filter")}>
            {filterTabs.map((tab) => <button
              key={tab.value}
              type="button"
              aria-pressed={filter === tab.value}
              className={filter === tab.value ? styles.filterActive : undefined}
              onClick={() => setFilter(tab.value)}
            >{tab.label}</button>)}
          </div>
        </div>

        {!rsvpOnly && importMessage && (
          <div
            className={importMessageIsError ? styles.importError : styles.importNotice}
            role={importMessageIsError ? "alert" : "status"}
          >
            {importMessage}
          </div>
        )}

        {guestError && (
          <div role="alert" className={styles.importError}>
            {guestError}
            <button type="button" className="btn-outline" onClick={() => void loadGuests(selectedEventId)}>
              {gt("retry")}
            </button>
          </div>
        )}

        {loadingGuests ? (
          <div className={styles.loadingState} role="status">
            <ApexLoader variant="inline" size={40} />
            {gt("loading")}
          </div>
        ) : filteredGuests.length === 0 ? (
          <div className={styles.emptyState}>
            {!selectedEventId ? (
              <>
                <h3>{gt("createEvent")}</h3>
                <Link className="btn-gold" href="/dashboard?view=create-event">{gt("createEvent")}</Link>
              </>
            ) : guests.length === 0 ? (
              <>
                <h3>{newlyCreated ? gt("eventReady") : gt("noGuests")}</h3>
                <p>{newlyCreated ? gt("eventReadyDescription") : gt("emptyGuestGuidance")}</p>
                {!rsvpOnly && <div className={styles.emptyActions}>
                  <button type="button" className={styles.addButton} onClick={() => { setEditGuest(null); setDialogOpen(true); }}><UserRoundPlus size={16} aria-hidden="true" />{gt("addFirstGuest")}</button>
                  <button type="button" className={styles.importButton} onClick={() => importInputRef.current?.click()}><Upload size={16} aria-hidden="true" />{gt("importCsv")}</button>
                </div>}
              </>
            ) : (
              <>
                <h3>{gt("noGuestMatches")}</h3>
                <p>{gt("noGuestMatchesDescription")}</p>
              </>
            )}
          </div>
        ) : (
          <>
          <div className={styles.mobileList}>
            {filteredGuests.map((guest) => (
              <article
                key={guest.id}
                className={`${styles.mobileGuest}${highlightedRsvpIds.has(guest.id) ? " rsvp-row-highlight" : ""}`}
              >
                <div className={styles.mobileGuestTop}>
                  <span className={styles.avatar} aria-hidden="true">{guestInitials(guest.full_name)}</span>
                  <div className={styles.guestIdentity}>
                    <strong>{guest.full_name}</strong>
                    <span>{[guest.phone, guest.email].filter(Boolean).join(" · ") || gt("noPhone")}</span>
                  </div>
                  <GuestRsvpControl guest={guest} saving={rsvpSavingIds.has(guest.id)} error={rsvpErrors[guest.id]} onChange={(status) => changeGuestRsvp(guest, status)} />
                </div>
                {!rsvpOnly && <div
                  className={styles.mobileMeta}
                >
                  <span className="badge">{guest.category || gt("single")}</span>
                  <span className={`badge ${invitationTone(guest.invitation_status)} ${styles.invitationBadge}`}>{invitationLabel(guest.invitation_status)}</span>
                </div>}
                {!rsvpOnly && <details className={styles.actionMenu}>
                  <summary aria-label={`${gt("details")} ${guest.full_name}`}><MoreHorizontal size={16} aria-hidden="true" />{gt("details")}</summary>
                  <div className={styles.actionMenuItems}>
                    <button type="button" onClick={() => { setEditGuest(guest); setDialogOpen(true); }}>{gt("edit")}</button>
                    <Link href={`/dashboard?view=cards&event=${encodeURIComponent(selectedEventId)}&guest=${encodeURIComponent(guest.id)}`}><Wand2 size={14} aria-hidden="true" />{gt("createCard")}</Link>
                    <button type="button" className={styles.deleteAction} onClick={() => void removeGuest(guest)}><Trash2 size={14} aria-hidden="true" />{gt("delete")}</button>
                  </div>
                </details>}
              </article>
            ))}
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{gt("fullName")}</th>
                  {!rsvpOnly && <th>{gt("category")}</th>}
                  {!rsvpOnly && <th>{gt("invitation")}</th>}
                  <th>{gt("rsvp")}</th>
                  {!rsvpOnly && <th className={styles.actionsHeading}>{gt("actions")}</th>}
                </tr>
              </thead>
              <tbody>
                {filteredGuests.map((guest) => (
                  <tr
                    key={guest.id}
                    className={highlightedRsvpIds.has(guest.id) ? "rsvp-row-highlight" : undefined}
                  >
                    <td>
                      <div className={styles.guestCell}>
                        <span className={styles.avatar} aria-hidden="true">{guestInitials(guest.full_name)}</span>
                        <span className={styles.guestIdentity}><strong>{guest.full_name}</strong><small>{[guest.phone, guest.email].filter(Boolean).join(" · ") || gt("noPhone")}</small></span>
                      </div>
                    </td>
                    {!rsvpOnly && <td>
                      <span className="badge">{guest.category || gt("single")}</span>
                    </td>}
                    {!rsvpOnly && <td>
                      <span className={`badge ${invitationTone(guest.invitation_status)} ${styles.invitationBadge}`}>{invitationLabel(guest.invitation_status)}</span>
                    </td>}
                    <td>
                      <GuestRsvpControl guest={guest} saving={rsvpSavingIds.has(guest.id)} error={rsvpErrors[guest.id]} onChange={(status) => changeGuestRsvp(guest, status)} />
                    </td>
                    {!rsvpOnly && <td className={styles.actionsCell}>
                      <details className={styles.actionMenu}>
                        <summary aria-label={`${gt("details")} ${guest.full_name}`}><MoreHorizontal size={16} aria-hidden="true" />{gt("details")}</summary>
                        <div className={styles.actionMenuItems}>
                          <button type="button" onClick={() => { setEditGuest(guest); setDialogOpen(true); }}>{gt("edit")}</button>
                          <Link href={`/dashboard?view=cards&event=${encodeURIComponent(selectedEventId)}&guest=${encodeURIComponent(guest.id)}`}><Wand2 size={14} aria-hidden="true" />{gt("createCard")}</Link>
                          <button type="button" className={styles.deleteAction} onClick={() => void removeGuest(guest)}><Trash2 size={14} aria-hidden="true" />{gt("delete")}</button>
                        </div>
                      </details>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      <GuestDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        guest={editGuest}
        eventName={selectedEvent?.title}
        onSave={saveGuest}
      />
    </div>
  );
}
