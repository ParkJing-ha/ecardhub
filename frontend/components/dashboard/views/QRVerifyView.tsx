import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  createCheckIn,
  getCheckins,
  getGuests,
  getInvitations,
  getUshers,
  saveUsher,
  revokeUsher,
  createUsherInvite,
  type CheckIn,
  type Guest,
  type Invitation,
  type Usher,
} from "@/lib/data";
import { CHECKPOINTS, formatDateTime } from "@/lib/constants";
import { useAppPreferences } from "../../AppPreferencesProvider";
import { QRScanner } from "../QRScanner";
import type { Event as DashboardEvent } from "../types";
import { useIsMobile } from "../hooks";
import { ApexLoader } from "@/components/ApexLoader";
import { Badge, SectionHeader } from "../ui";
import UsherDialog from "@/components/UsherDialog";
import { Plus, ShieldCheck } from "lucide-react";
import { DASHBOARD_DATA_CHANGED } from "@/lib/dashboard-updates";

export function QRVerifyView({ events, initialEventId, initialTab = "verify", canManageUshers = true }: { events: DashboardEvent[]; initialEventId?: string | null; initialTab?: string | null; canManageUshers?: boolean }) {
  const [eventId, setEventId] = useState(initialEventId ?? "");
  const selectedEventId = events.find((event) => event.id === eventId)?.id ?? initialEventId ?? events[0]?.id ?? "";

  // A different event gets fresh state and releases any active camera or pending scan.
  return <EventQRVerifyView key={selectedEventId} events={events} selectedEventId={selectedEventId} onEventChange={setEventId} initialTab={initialTab} canManageUshers={canManageUshers} />;
}

function EventQRVerifyView({ events, selectedEventId, onEventChange, initialTab, canManageUshers }: {
  events: DashboardEvent[];
  selectedEventId: string;
  onEventChange: (id: string) => void;
  initialTab?: string | null;
  canManageUshers: boolean;
}) {
  const isMobile = useIsMobile();
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const [checkpoint, setCheckpoint] = useState(CHECKPOINTS[0]);
  const [scanInput, setScanInput] = useState("");
  const [guests, setGuests] = useState<Guest[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [checkins, setCheckins] = useState<CheckIn[]>([]);
  const [ushers, setUshers] = useState<Usher[]>([]);
  const [activeTab, setActiveTab] = useState(initialTab === "checkins" || (initialTab === "ushers" && canManageUshers) ? initialTab : "verify");
  const [usherDialogOpen, setUsherDialogOpen] = useState(false);
  const [loading, setLoading] = useState(Boolean(selectedEventId));
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const verifyingRef = useRef(false);
  const [scanResult, setScanResult] = useState<{
    type: "success" | "error" | "duplicate";
    message: string;
    guestName?: string;
  } | null>(null);

  useEffect(() => {
    if (!selectedEventId) return;
    let active = true;
    let version = 0;
    const load = async (showLoading: boolean) => {
      const current = ++version;
      if (showLoading) setLoading(true);
      try {
        const [nextGuests, nextInvitations, nextCheckins] = await Promise.all([
          getGuests(selectedEventId),
          getInvitations(selectedEventId),
          getCheckins(selectedEventId),
        ]);
        if (!active || current !== version) return;
        setGuests(nextGuests);
        setInvitations(nextInvitations);
        setCheckins(nextCheckins);
        setLoadError("");
      } catch (error) {
        if (active && current === version) setLoadError(error instanceof Error ? error.message : "Unable to load this event's check-in data.");
      } finally {
        if (active && current === version) setLoading(false);
      }
    };
    void load(true);
    const refreshAfterWrite = () => {
      if (document.visibilityState === "visible") void load(false);
    };
    window.addEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
    return () => {
      active = false;
      version += 1;
      window.removeEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
    };
  }, [selectedEventId, loadAttempt]);

  // Check-ins can be recorded by another organizer or usher on a different
  // device, so keep the dashboard current without requiring a page reload.
  useEffect(() => {
    if (!selectedEventId) return;
    let active = true;
    let requestInFlight = false;

    const syncCheckins = async () => {
      if (document.visibilityState !== "visible" || requestInFlight) return;
      requestInFlight = true;
      try {
        const latest = await getCheckins(selectedEventId);
        if (active) setCheckins(latest);
      } catch {
        // A missed poll should not interrupt scanning; the next poll retries.
      } finally {
        requestInFlight = false;
      }
    };

    const interval = window.setInterval(() => void syncCheckins(), 5000);
    document.addEventListener("visibilitychange", syncCheckins);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", syncCheckins);
    };
  }, [selectedEventId]);

  useEffect(() => {
    if (!selectedEventId || !canManageUshers) return;
    let active = true;
    getUshers(selectedEventId).then((next) => { if (active) setUshers(next); }).catch((error) => { if (active) setLoadError(error instanceof Error ? error.message : "Unable to load ushers."); });
    return () => { active = false; };
  }, [selectedEventId, canManageUshers]);

  const onSaveUsher = async (form: { usher_name: string; usher_email: string; usher_phone: string; checkpoints: string[] }) => {
    const created = await saveUsher(selectedEventId, form);
    setUshers((current) => [created, ...current]);
    setUsherDialogOpen(false);
  };

  const onRevokeUsher = async (usherId: string) => {
    await revokeUsher(selectedEventId, usherId);
    setUshers((current) => current.map((usher) => usher.id === usherId ? { ...usher, status: "revoked" } : usher));
  };

  const checkedIn = checkins.filter((checkin) => checkin.checkpoint === checkpoint).length;
  const arrivalRate = guests.length ? Math.round((checkedIn / guests.length) * 100) : 0;
  const unavailable = !selectedEventId || loading || Boolean(loadError);

  const verify = async (input: string, fromCamera = false) => {
    if (unavailable || verifyingRef.current) return;
    const code = input.trim();

    if (!selectedEventId || !code) {
      setScanResult({
        type: "error",
        message: sw ? "Andika namba ya kadi yenye tarakimu nne." : "Enter the four-digit card number.",
      });
      return;
    }

    const normalized = code.toLowerCase();
    const cardNumber = /^[0-9]{1,4}$/.test(code) ? code.padStart(4, "0") : null;
    // A printed number belongs to this event. Internal row IDs are never card numbers.
    // Keep the original opaque QR token valid for previously downloaded cards too.
    const invitation = fromCamera
      ? invitations.find((item) => item.qr_data.toLowerCase() === normalized)
      : cardNumber
        ? invitations.find((item) => item.invitation_code === cardNumber)
        : invitations.find((item) => item.qr_data.toLowerCase() === normalized);

    if (!invitation) {
      setScanResult({
        type: "error",
        message: sw ? "Code hii ya mwaliko haipo kwenye sherehe iliyochaguliwa." : "Invitation code not found for this event.",
      });
      return;
    }

    if (fromCamera) setScanInput(invitation.invitation_code);

    verifyingRef.current = true;
    setVerifying(true);
    setScanResult(null);
    try {
      const checkin = await createCheckIn(selectedEventId, {
        invitation_id: invitation.id,
        checkpoint,
        device_id: window.navigator.userAgent.slice(0, 100),
      });
      setScanResult({
        type: "success",
        message: sw ? "Mgeni amesajiliwa kuingia." : "Guest checked in successfully.",
        guestName: invitation.guest_name,
      });
      setScanInput("");
      setCheckins((previous) => [checkin, ...previous.filter((item) => item.id !== checkin.id)]);
    } catch (error) {
      const duplicate = error instanceof ApiError && error.status === 409;
      setScanResult({
        type: duplicate ? "duplicate" : "error",
        message: duplicate
          ? (sw ? "Kadi hii imeshatumika kwenye sehemu hii ya uhakiki." : "This invitation has already been checked in at this checkpoint.")
          : error instanceof ApiError
            ? error.message
            : (sw ? "Uhakiki umeshindikana. Angalia intaneti kisha jaribu tena." : "Check-in failed. Check your connection and try again."),
        guestName: invitation.guest_name,
      });
    } finally {
      verifyingRef.current = false;
      setVerifying(false);
    }
  };

  return (
    <div>
      <SectionHeader title={sw ? "Uhakiki wa Wageni kwa QR" : "QR Guest Verification"} />
      {!selectedEventId && <p className="mb-4 text-sm text-muted-foreground">{sw ? "Hakuna sherehe ya kuhakiki. Tengeneza sherehe au omba upangiwe sherehe." : "No events available. Create an event or ask the organizer to assign you to one."}</p>}
      {loadError && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
          <p role="alert" className="text-destructive">{loadError}</p>
          <button type="button" className="btn-outline rounded-lg px-3 py-2" onClick={() => {
            setLoading(true);
            setLoadError("");
            setLoadAttempt((attempt) => attempt + 1);
          }}>{sw ? "Jaribu tena" : "Try again"}</button>
        </div>
      )}

      <div className="card-base p-4" style={{ marginBottom: 18 }}>
        <label style={{ display: "grid", gap: 6, maxWidth: 360 }}>
          <span style={{ color: "var(--muted-foreground)", fontSize: 12, fontWeight: 600 }}>
            {sw ? "Sherehe" : "Event"}
          </span>
          <select
            value={selectedEventId}
            aria-label={sw ? "Sherehe" : "Event"}
            disabled={verifying || events.length === 0}
            onChange={(event) => {
              onEventChange(event.target.value);
            }}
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
      </div>

      <div className="cm-filters qr-workspace-tabs" aria-label={sw ? "Vichupo vya QR" : "QR verification sections"} style={{ marginBottom: 18, width: "fit-content", maxWidth: "100%", overflowX: "auto" }}>
        {[{ id: "verify", label: sw ? "Hakiki QR" : "QR Verification" }, { id: "checkins", label: sw ? `Walioingia (${checkins.length})` : `Check-ins (${checkins.length})` }, ...(canManageUshers ? [{ id: "ushers", label: sw ? `Wasimamizi (${ushers.length})` : `Ushers (${ushers.length})` }] : [])].map((tab) => <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} className={activeTab === tab.id ? "cm-filter-active" : ""} onClick={() => setActiveTab(tab.id)}>{tab.label}</button>)}
      </div>

      {activeTab === "verify" && <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "1fr" : "1fr 360px",
          gap: 20,
          alignItems: "start",
        }}
      >
        <div>
          <div style={{ marginBottom: 20 }}>
            <label
              style={{
                display: "block",
                fontSize: 12,
                color: "var(--muted-foreground)",
                marginBottom: 8,
                textTransform: "uppercase",
                fontWeight: 600,
              }}
            >
              {sw ? "Sehemu ya uhakiki" : "Active Checkpoint"}
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {CHECKPOINTS.map((item) => (
                <button
                  key={item}
                  disabled={verifying}
                  aria-pressed={checkpoint === item}
                  onClick={() => {
                    setCheckpoint(item);
                    setScanResult(null);
                  }}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 8,
                    fontSize: 13,
                    border: "1px solid",
                    borderColor:
                      checkpoint === item ? "#c9a84c" : "rgba(201,168,76,0.2)",
                    background:
                      checkpoint === item ? "rgba(201,168,76,0.12)" : "transparent",
                    color:
                      checkpoint === item
                        ? "var(--accent-text)"
                        : "var(--muted-foreground)",
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div className="card-base p-5" style={{ marginBottom: 20 }}>
            <QRScanner
              key={checkpoint}
              disabled={unavailable || verifying}
              onScan={(code) => {
                void verify(code, true);
              }}
            />
            {loading ? (
              <div className="mb-3 flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <ApexLoader variant="inline" size={28} />
                <span>{sw ? "Taarifa za sherehe zinapakiwa…" : "Loading event data…"}</span>
              </div>
            ) : (
              <p className="mb-3 text-sm text-muted-foreground" role="status">
                {sw ? "Unaweza pia kuandika code iliyo kwenye kadi. Uhakiki unahitaji intaneti." : "You can also enter the code printed on the card. Verification requires an internet connection."}
              </p>
            )}
            <form className="flex flex-wrap gap-2" onSubmit={(event) => {
              event.preventDefault();
              void verify(scanInput);
            }}>
              <input
                className="min-w-0 flex-1 basis-44"
                aria-label={sw ? "Namba ya kadi yenye tarakimu nne" : "Four-digit card number"}
                placeholder={sw ? "Namba ya kadi, mfano 0001" : "Card number, e.g. 0001"}
                inputMode="numeric"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={unavailable || verifying}
                value={scanInput}
                onChange={(event) => setScanInput(event.target.value)}
              />
              <button
                type="submit"
                className="btn-gold"
                style={{ padding: "10px 20px", borderRadius: 8, whiteSpace: "nowrap" }}
                disabled={unavailable || verifying || !scanInput.trim()}
              >
                {verifying ? (sw ? "Inahakiki…" : "Verifying…") : (sw ? "Hakiki" : "Verify")}
              </button>
            </form>
          </div>

          {scanResult && (
            <div
              role="status"
              aria-live="polite"
              style={{
                padding: "16px 20px",
                borderRadius: 10,
                border: "1px solid",
                background:
                  scanResult.type === "success"
                    ? "rgba(34,197,94,0.1)"
                    : scanResult.type === "duplicate"
                      ? "rgba(245,158,11,0.1)"
                      : "rgba(239,68,68,0.1)",
                borderColor:
                  scanResult.type === "success"
                    ? "#22c55e44"
                    : scanResult.type === "duplicate"
                      ? "#f59e0b44"
                      : "#ef444444",
              }}
            >
              <div
                style={{
                  color:
                    scanResult.type === "success"
                      ? "#22c55e"
                      : scanResult.type === "duplicate"
                        ? "var(--amber-text)"
                        : "#ef4444",
                  fontWeight: 700,
                }}
              >
                {scanResult.type === "success"
                  ? (sw ? "Ameruhusiwa Kuingia" : "Checked In")
                  : scanResult.type === "duplicate"
                    ? (sw ? "Ameshaingia" : "Already Checked In")
                    : (sw ? "Uhakiki Umeshindikana" : "Verification Failed")}
              </div>
              <div style={{ color: "var(--foreground)", marginTop: 4 }}>
                {scanResult.guestName && `${scanResult.guestName} - `}
                {scanResult.message}
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card-base p-5">
            <h3
              style={{
                fontFamily: "DM Serif Display, serif",
                fontSize: 17,
                margin: "0 0 14px",
                color: "var(--foreground)",
              }}
            >
              {sw ? "Hali ya Wageni" : "Check-in Status"}
            </h3>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
                marginBottom: 14,
              }}
            >
              <div style={{ textAlign: "center", padding: 12, background: "rgba(34,197,94,0.08)", borderRadius: 8 }}>
                <div style={{ fontFamily: "DM Serif Display, serif", fontSize: 28, color: "#22c55e" }}>
                  {loading ? "..." : checkedIn}
                </div>
                <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{sw ? "Walioingia" : "Checked In"}</div>
              </div>
              <div style={{ textAlign: "center", padding: 12, background: "rgba(245,158,11,0.08)", borderRadius: 8 }}>
                <div style={{ fontFamily: "DM Serif Display, serif", fontSize: 28, color: "var(--amber-text)" }}>
                  {Math.max(guests.length - checkedIn, 0)}
                </div>
                <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{sw ? "Wanaosubiriwa" : "Pending"}</div>
              </div>
            </div>
            <div style={{ height: 8, background: "rgba(255,255,255,0.06)", borderRadius: 4, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${arrivalRate}%`, background: "linear-gradient(90deg,#22c55e,#c9a84c)" }} />
            </div>
            <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginTop: 6, textAlign: "center" }}>
              {arrivalRate}% {sw ? "wameingia kupitia" : "arrival rate at"} {checkpoint}
            </div>
          </div>

          <div className="card-base p-5">
            <h3
              style={{
                fontFamily: "DM Serif Display, serif",
                fontSize: 17,
                margin: "0 0 14px",
                color: "var(--foreground)",
              }}
            >
              {sw ? "Walioingia Hivi Karibuni" : "Recent Check-ins"}
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 300, overflowY: "auto" }}>
              {checkins.length === 0 && (
                <div style={{ color: "var(--muted-foreground)", fontSize: 13, textAlign: "center", padding: "18px 0" }}>
                  {sw ? "Hakuna mgeni aliyesajiliwa kuingia bado" : "No check-ins yet"}
                </div>
              )}
              {checkins.slice(0, 10).map((checkin) => (
                <div
                  key={checkin.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "9px 10px",
                    background: "var(--secondary)",
                    borderRadius: 8,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "var(--foreground)" }}>
                      {checkin.guest_name}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginTop: 3 }}>
                      <Badge status={checkin.checkpoint} /> {formatDateTime(checkin.timestamp)}
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: "#22c55e" }}>
                    {checkin.status.replace("_", " ")}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>}

      {activeTab === "checkins" && <section className="card-base qr-management-panel">
        <header className="cm-section-heading"><div><h2>{sw ? "Historia ya Check-in" : "Check-in history"}</h2><p className="cm-muted">{sw ? "Wageni waliothibitishwa kwenye kila checkpoint." : "Guests verified at each checkpoint."}</p></div><ShieldCheck size={22} /></header>
        {checkins.length === 0 ? <p className="cm-empty">{sw ? "Hakuna check-in bado." : "No check-ins yet."}</p> : <div className="cm-card-list">{checkins.map((item) => <div className="cm-card-row" key={item.id}><span className="cm-avatar">{item.guest_name.slice(0, 1).toUpperCase()}</span><span className="cm-card-person"><strong>{item.guest_name}</strong><small>{item.checkpoint} · {item.usher_name || (sw ? "Hakuna usher" : "No usher")}</small></span><span className="cm-card-status">{formatDateTime(item.timestamp)}</span></div>)}</div>}
      </section>}

      {activeTab === "ushers" && canManageUshers && <section className="card-base qr-management-panel">
        <header className="cm-section-heading"><div><h2>{sw ? "Wasimamizi wa Check-in" : "Check-in ushers"}</h2><p className="cm-muted">{sw ? "Panga wafanyakazi wa uhakiki na nakili link zao za kuingia." : "Assign check-in staff and copy their access links."}</p></div><button type="button" className="btn-gold cm-button" onClick={() => setUsherDialogOpen(true)}><Plus size={16} />{sw ? "Ongeza usher" : "Add usher"}</button></header>
        {ushers.length === 0 ? <p className="cm-empty">{sw ? "Hakuna usher aliyepangiwa tukio hili." : "No ushers are assigned to this event."}</p> : <div className="cm-card-list">{ushers.map((usher) => <UsherManagementRow key={usher.id} usher={usher} eventId={selectedEventId} onRevoke={onRevokeUsher} sw={sw} />)}</div>}
        <UsherDialog open={usherDialogOpen} onOpenChange={setUsherDialogOpen} eventName={events.find((event) => event.id === selectedEventId)?.title} onSave={onSaveUsher} />
      </section>}
    </div>
  );
}

function UsherManagementRow({ usher, eventId, onRevoke, sw }: {
  usher: Usher;
  eventId: string;
  onRevoke: (usherId: string) => Promise<void>;
  sw: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const copyInvite = async () => {
    setBusy(true);
    setNotice("");
    try {
      const invite = await createUsherInvite(eventId, usher.id);
      await navigator.clipboard.writeText(invite.invite_url);
      setNotice(sw ? "Link ya usher imenakiliwa." : "Usher access link copied.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : (sw ? "Imeshindikana kuunda link." : "Unable to create invite link."));
    } finally {
      setBusy(false);
    }
  };
  return <article className="cm-usher-row"><div className="cm-usher-info"><span className="cm-avatar"><ShieldCheck size={17} /></span><div className="cm-card-person"><strong>{usher.usher_name}</strong><small>{usher.usher_phone || usher.usher_email || (sw ? "Hakuna mawasiliano" : "No contact")}</small><small>{usher.checkpoints.join(" · ")}</small></div><span className="cm-card-status">{usher.status}</span></div><div className="cm-usher-actions"><button type="button" className="btn-outline cm-button" disabled={busy || usher.status !== "active"} onClick={() => void copyInvite()}>{busy ? (sw ? "Inatengeneza…" : "Creating…") : (sw ? "Nakili link" : "Copy invite link")}</button>{usher.status === "active" && <button type="button" className="btn-outline cm-button" onClick={() => void onRevoke(usher.id)}>{sw ? "Futa ruhusa" : "Revoke access"}</button>}</div>{notice && <p role="status" className="cm-inline-note">{notice}</p>}</article>;
}
