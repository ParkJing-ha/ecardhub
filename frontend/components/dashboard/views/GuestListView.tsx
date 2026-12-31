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
import { useIsMobile } from "../hooks";
import { SectionHeader } from "../ui";
import { Plus, Search, Trash2, Upload, Wand2 } from "lucide-react";
import { ApexLoader } from "@/components/ApexLoader";
import { useLoader } from "@/components/LoaderProvider";
import GuestRsvpControl from "@/components/GuestRsvpControl";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { translate } from "@/lib/i18n";

export function GuestListView({
  events,
  initialEventId,
  initialFilter = "all",
  rsvpOnly = false,
}: {
  events: DashboardEvent[];
  initialEventId?: string | null;
  initialFilter?: string;
  rsvpOnly?: boolean;
}) {
  const { showSuccess } = useLoader();
  const { language } = useAppPreferences();
  const rsvpText = (key: string) => translate(language, "rsvp", key);
  const isMobile = useIsMobile();
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedEventId, setSelectedEventId] = useState(
    initialEventId && events.some((event) => event.id === initialEventId)
      ? initialEventId
      : events[0]?.id ?? "",
  );
  const [guests, setGuests] = useState<Guest[]>([]);
  const guestsRef = useRef(guests);
  guestsRef.current = guests;
  const selectedEventIdRef = useRef(selectedEventId);
  const previousInitialEventId = useRef(initialEventId);
  const loadVersion = useRef(0);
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
    queueMicrotask(() => {
      const requestedEventChanged = previousInitialEventId.current !== initialEventId;
      previousInitialEventId.current = initialEventId;
      if (requestedEventChanged && initialEventId && events.some((event) => event.id === initialEventId)) {
        selectEvent(initialEventId);
        return;
      }
      if (events.some((event) => event.id === selectedEventIdRef.current)) return;
      selectEvent(events.find((event) => event.id === initialEventId)?.id ?? events[0]?.id ?? "");
    });
  }, [events, initialEventId, selectEvent]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; loadVersion.current += 1; };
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

    try {
      if (!silent) {
        loadingGuestsRef.current = true;
        setLoadingGuests(true);
        setGuestError(null);
      }
      const nextGuests = await getGuests(eventId);
      if (!mounted.current || version !== loadVersion.current || selectedEventIdRef.current !== eventId) return;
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
      if (!mounted.current || version !== loadVersion.current || selectedEventIdRef.current !== eventId) return;
      if (!silent) setGuestError(error instanceof Error ? error.message : "Unable to load guests.");
    } finally {
      if (mounted.current && version === loadVersion.current && selectedEventIdRef.current === eventId) {
        loadingGuestsRef.current = false;
        setLoadingGuests(false);
      }
    }
  }, [selectedEventId]);

  useEffect(() => {
    void loadGuests();
  }, [loadGuests]);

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
      const matchesFilter =
        filter === "all" ||
        guest.category === filter ||
        guest.rsvp_status === filter ||
        guest.invitation_status === filter;

      return matchesSearch && matchesFilter;
    });
  }, [filter, guests, query]);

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
          setImportMessage(`All guests in this file are already in the list. Skipped ${prepared.skipped_count} duplicate guests.`);
        }
        return;
      }

      const created = await createGuests(eventId, prepared.guests);

      if (mounted.current && selectedEventIdRef.current === eventId) {
        setGuests([...existingGuests, ...created]);
        setImportMessage(
          `Imported ${created.length} guests from ${file.name}.` +
            (prepared.skipped_count ? ` Skipped ${prepared.skipped_count} duplicate guests.` : ""),
        );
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
        setImportMessage(error instanceof Error ? error.message : "Could not import guests.");
      }
    } finally {
      importInFlight.current = false;
      if (mounted.current) setImporting(false);

      if (importInput) importInput.value = "";
    }
  };

  return (
    <div>
      <SectionHeader
        title={rsvpOnly ? "RSVP" : "Guest List"}
        action={!rsvpOnly && (
          <button
            className="btn-gold"
            disabled={!selectedEventId || loadingGuests || importing}
            style={{
              padding: "10px 18px",
              borderRadius: 8,
              fontSize: 14,
              opacity: selectedEventId && !loadingGuests && !importing ? 1 : 0.55,
            }}
            onClick={() => {
              setEditGuest(null);
              setDialogOpen(true);
            }}
          >
            <Plus size={16} style={{ display: "inline", marginRight: 6 }} />
            Add Guest
          </button>
        )}
      />

      <div
        className="card-base"
        style={{
          padding: 16,
          marginBottom: 16,
          display: "grid",
          gridTemplateColumns: isMobile ? "1fr" : "minmax(240px, 320px) 1fr",
          gap: 12,
          alignItems: "end",
        }}
      >
        <label style={{ display: "grid", gap: 6 }}>
          <span style={{ color: "var(--muted-foreground)", fontSize: 12, fontWeight: 600 }}>
            Event
          </span>
          <select
            value={selectedEventId}
            onChange={(event) => selectEvent(event.target.value)}
            style={{
              height: 38,
              borderRadius: 8,
              border: "1px solid rgba(201,168,76,0.22)",
              background: "var(--card)",
              color: "var(--foreground)",
              padding: "0 10px",
            }}
          >
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title}
              </option>
            ))}
          </select>
        </label>

        <div
          style={{
            color: "var(--muted-foreground)",
            fontSize: 13,
            display: "flex",
            justifyContent: isMobile ? "flex-start" : "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span>
            {selectedEvent
              ? `${selectedEvent.category} · ${selectedEvent.date}`
              : "Select an event to manage its guests."}
          </span>
        </div>
      </div>

      <div className="card-base" style={{ overflow: "hidden" }}>
        <div
          style={{
            padding: 16,
            borderBottom: "1px solid rgba(201,168,76,0.14)",
            display: "flex",
            flexDirection: isMobile ? "column" : "row",
            gap: 12,
            alignItems: isMobile ? "stretch" : "center",
          }}
        >
          <div style={{ position: "relative", flex: "1 1 360px", minWidth: isMobile ? 0 : 280 }}>
            <Search
              size={16}
              style={{
                position: "absolute",
                left: 12,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--muted-foreground)",
              }}
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search guests..."
              style={{
                width: "100%",
                boxSizing: "border-box",
                height: 38,
                borderRadius: 8,
                border: "1px solid rgba(201,168,76,0.22)",
                background: "transparent",
                color: "var(--foreground)",
                padding: "0 12px 0 36px",
              }}
            />
          </div>

          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            style={{
              minWidth: isMobile ? 0 : 190,
              height: 38,
              borderRadius: 8,
              border: "1px solid rgba(201,168,76,0.22)",
              background: "var(--card)",
              color: "var(--foreground)",
              padding: "0 10px",
            }}
          >
            <option value="all">{rsvpText("filterAll")}</option>
            {!rsvpOnly && <option value="Single">Single</option>}
            {!rsvpOnly && <option value="Double/Couple">Double/Couple</option>}
            {!rsvpOnly && <option value="VIP">VIP</option>}
            <option value="pending">{rsvpText("filterPending")}</option>
            <option value="accepted">{rsvpText("filterAccepted")}</option>
            <option value="declined">{rsvpText("filterDeclined")}</option>
            {!rsvpOnly && <option value="not_sent">Not yet invited</option>}
          </select>

          {!rsvpOnly && <><input
            ref={importInputRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            className="hidden"
            onChange={(event) => importGuests(event.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            className="btn-outline"
            disabled={!selectedEventId || importing}
            style={{
              height: 38,
              padding: "0 14px",
              borderRadius: 8,
              fontSize: 13,
              opacity: !selectedEventId || importing ? 0.55 : 1,
            }}
            onClick={() => importInputRef.current?.click()}
          >
            {importing ? (
              <ApexLoader variant="inline" size={24} />
            ) : (
              <Upload size={16} style={{ display: "inline", marginRight: 6 }} />
            )}
            Import
          </button></>}
        </div>

        {!rsvpOnly && importMessage && (
          <div
            role={importMessageIsError ? "alert" : "status"}
            style={{
              margin: "14px 16px 0",
              border: "1px solid rgba(201,168,76,0.18)",
              borderRadius: 8,
              padding: "10px 12px",
              color: importMessageIsError ? "var(--destructive)" : "var(--muted-foreground)",
              fontSize: 13,
              background: "rgba(255,255,255,0.03)",
            }}
          >
            {importMessage}
          </div>
        )}

        {guestError && (
          <div role="alert" style={{ padding: 16, color: "var(--destructive)", fontSize: 14 }}>
            {guestError}
          </div>
        )}

        {loadingGuests ? (
          <div style={{ padding: 32, color: "var(--accent-text)", textAlign: "center" }}>
            <ApexLoader variant="inline" size={40} />
            Loading guests...
          </div>
        ) : filteredGuests.length === 0 ? (
          <div style={{ padding: 32, color: "var(--muted-foreground)", textAlign: "center" }}>
            {selectedEventId
              ? "No guests found for this event."
              : "Create an event first, then add guests here."}
          </div>
        ) : isMobile ? (
          <div
            style={{
              display: "grid",
              gap: 12,
              padding: 12,
            }}
          >
            {filteredGuests.map((guest) => (
              <div
                key={guest.id}
                className={highlightedRsvpIds.has(guest.id) ? "rsvp-row-highlight" : undefined}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  padding: 14,
                  background: "var(--card)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        color: "var(--foreground)",
                        fontWeight: 700,
                        fontSize: 14,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {guest.full_name}
                    </div>
                    <div
                      style={{
                        color: "var(--muted-foreground)",
                        fontSize: 12,
                        marginTop: 4,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {guest.phone || "No phone"}
                      {guest.email ? ` · ${guest.email}` : ""}
                    </div>
                  </div>
                  <GuestRsvpControl guest={guest} saving={rsvpSavingIds.has(guest.id)} error={rsvpErrors[guest.id]} onChange={(status) => changeGuestRsvp(guest, status)} />
                </div>
                {!rsvpOnly && <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  <span className="badge">{guest.category || "Single"}</span>
                  <span
                    className="badge"
                    style={{
                      background: "var(--muted)",
                      color: "var(--muted-foreground)",
                      textTransform: "capitalize",
                    }}
                  >
                    {guest.invitation_status || "not_sent"}
                  </span>
                </div>}
                {!rsvpOnly && <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  <button
                    type="button"
                    className="btn-outline"
                    style={{ minHeight: 44, borderRadius: 8 }}
                    onClick={() => {
                      setEditGuest(guest);
                      setDialogOpen(true);
                    }}
                  >
                    Edit
                  </button>
                  <Link
                    href={`/dashboard?view=cards&event=${encodeURIComponent(selectedEventId)}&guest=${encodeURIComponent(guest.id)}`}
                    className="btn-outline"
                    aria-label={`Create card for ${guest.full_name}`}
                    style={{ minHeight: 44, borderRadius: 8, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5, padding: "0 6px", fontSize: 12, color: "var(--accent-text)" }}
                  >
                    <Wand2 size={14} />Create card
                  </Link>
                  <button
                    type="button"
                    className="btn-outline"
                    style={{
                      minHeight: 44,
                      borderRadius: 8,
                      color: "var(--destructive)",
                    }}
                    onClick={() => removeGuest(guest)}
                    aria-label={`Delete ${guest.full_name}`}
                  >
                    <Trash2 size={16} style={{ display: "inline", marginRight: 6 }} />
                    Delete
                  </button>
                </div>}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 1040, borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid rgba(201,168,76,0.14)",
                    color: "var(--muted-foreground)",
                    textAlign: "left",
                  }}
                >
                  <th style={{ padding: 12, fontWeight: 600 }}>Full Name</th>
                  <th style={{ padding: 12, fontWeight: 600 }}>Phone</th>
                  <th style={{ padding: 12, fontWeight: 600 }}>Email</th>
                  {!rsvpOnly && <th style={{ padding: 12, fontWeight: 600 }}>Category</th>}
                  {!rsvpOnly && <th style={{ padding: 12, fontWeight: 600 }}>Invitation</th>}
                  <th style={{ padding: 12, fontWeight: 600 }}>RSVP</th>
                  {!rsvpOnly && <th style={{ padding: 12, fontWeight: 600, textAlign: "right" }}>
                    Actions
                  </th>}
                </tr>
              </thead>
              <tbody>
                {filteredGuests.map((guest) => (
                  <tr
                    key={guest.id}
                    className={highlightedRsvpIds.has(guest.id) ? "rsvp-row-highlight" : undefined}
                    style={{ borderBottom: "1px solid rgba(201,168,76,0.08)" }}
                  >
                    <td style={{ padding: 12, color: "var(--foreground)", fontWeight: 600 }}>
                      {guest.full_name}
                    </td>
                    <td style={{ padding: 12, color: "var(--muted-foreground)", overflowWrap: "anywhere" }}>
                      {guest.phone || "-"}
                    </td>
                    <td style={{ padding: 12, color: "var(--muted-foreground)", overflowWrap: "anywhere" }}>
                      {guest.email || "-"}
                    </td>
                    {!rsvpOnly && <td style={{ padding: 12 }}>
                      <span className="badge">{guest.category || "Single"}</span>
                    </td>}
                    {!rsvpOnly && <td style={{ padding: 12, color: "var(--muted-foreground)", textTransform: "capitalize" }}>
                      {guest.invitation_status || "not_sent"}
                    </td>}
                    <td style={{ padding: 12 }}>
                      <GuestRsvpControl guest={guest} saving={rsvpSavingIds.has(guest.id)} error={rsvpErrors[guest.id]} onChange={(status) => changeGuestRsvp(guest, status)} />
                    </td>
                    {!rsvpOnly && <td style={{ padding: 12, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        style={{
                          height: 32,
                          minHeight: 44,
                          padding: "0 10px",
                          borderRadius: 8,
                          color: "var(--accent-text)",
                        }}
                        onClick={() => {
                          setEditGuest(guest);
                          setDialogOpen(true);
                        }}
                      >
                        Edit
                      </button>
                      <Link
                        href={`/dashboard?view=cards&event=${encodeURIComponent(selectedEventId)}&guest=${encodeURIComponent(guest.id)}`}
                        aria-label={`Create card for ${guest.full_name}`}
                        style={{ height: 44, minHeight: 44, display: "inline-flex", alignItems: "center", gap: 5, padding: "0 10px", borderRadius: 8, color: "var(--accent-text)" }}
                      >
                        <Wand2 size={15} />Create card
                      </Link>
                      <button
                        type="button"
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 8,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#ff6b6b",
                        }}
                        onClick={() => removeGuest(guest)}
                        aria-label={`Delete ${guest.full_name}`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
