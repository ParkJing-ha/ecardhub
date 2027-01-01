"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, CreditCard, Download, Layers, MapPin, Plus, Search, Send, Users, Wand2 } from "lucide-react";
import { ApexLoader } from "@/components/ApexLoader";
import { SearchInput } from "../SearchInput";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { createGuest, getEvent, getGuests, getInvitations, getTemplates, generateEventCards, getInvitation, sendInvitations, type Event, type Guest, type Invitation } from "@/lib/data";
import { formatDate, INVITATION_CHANNEL_OPTIONS } from "@/lib/constants";
import { retryableInvitationChannels, type InvitationDispatchMode } from "@/lib/invitation-delivery";
import { DASHBOARD_DATA_CHANGED } from "@/lib/dashboard-updates";
import { allTemplates, type Template } from "@/lib/templates";
import { translate } from "@/lib/i18n";
import InvitationCardPreview from "@/components/templates/InvitationCardPreview";
import GuestDialog from "@/components/GuestDialog";
import { useLoader } from "@/components/LoaderProvider";
import type { Event as DashboardEvent } from "../types";
import { GuestListView } from "./GuestListView";
import { ContributionsView } from "./ContributionsView";

type CardData = { event: Event; guests: Guest[]; invitations: Invitation[]; templates: Template[] };
type GuestFilter = "all" | "without" | "drafts" | "sent";
const GENERATION_BATCH_SIZE = 100;

async function downloadCard(invitation: Invitation) {
  const card = invitation.card_svg ? invitation : await getInvitation(invitation.event_id, invitation.id);
  if (!card.card_svg) throw new Error(`Saved card for ${invitation.guest_name} is unavailable.`);
  const svgUrl = URL.createObjectURL(new Blob([card.card_svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = svgUrl;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 1600;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to prepare the card download.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Unable to download this card.")), "image/png"));
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${card.invitation_code || "invitation"}.png`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function CardManagementView({ events, initialEventId, initialGuestId, initialTemplateId, initialTab, initialData, embedded = false }: {
  events: DashboardEvent[];
  initialEventId?: string | null;
  initialGuestId?: string | null;
  initialTemplateId?: string | null;
  initialTab?: string | null;
  initialData?: CardData;
  embedded?: boolean;
}) {
  const router = useRouter();
  const { showSuccess } = useLoader();
  const { language } = useAppPreferences();
  const tx = useCallback((key: string) => translate(language, "cardManagement", key), [language]);
  const eventId = initialEventId || events[0]?.id || "";
  const [data, setData] = useState<CardData | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<GuestFilter>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewGuestId, setPreviewGuestId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [channel, setChannel] = useState<InvitationDispatchMode>("whatsapp");
  const [busy, setBusy] = useState<"generate" | "send" | "download" | null>(null);
  const [completed, setCompleted] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [addGuestOpen, setAddGuestOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState(
    initialTab === "guests" || initialTab === "rsvp" || initialTab === "contributions"
      ? initialTab
      : "overview",
  );
  const operationLock = useRef(false);
  const requestVersion = useRef(0);

  useEffect(() => {
    queueMicrotask(() => {
      setWorkspaceTab(
        initialTab === "guests" || initialTab === "rsvp" || initialTab === "contributions"
          ? initialTab
          : "overview",
      );
    });
  }, [initialTab]);

  const load = useCallback(async (showSpinner = true) => {
    const version = ++requestVersion.current;
    if (showSpinner) setLoading(true);
    setError("");
    try {
      const [event, guests, invitations, templates] = await Promise.all([
        getEvent(eventId), getGuests(eventId), getInvitations(eventId), getTemplates(eventId),
      ]);
      if (version !== requestVersion.current) return;
      if (!event) throw new Error(tx("eventUnavailable"));
      const savedTemplates = templates.filter((item) => String(item.event) === eventId);
      setData({ event, guests, invitations, templates: savedTemplates });
      setSelectedIds((current) => new Set([...current].filter((id) => guests.some((guest) => guest.id === id))));
      setTemplateId((current) => savedTemplates.some((item) => item.id === current) ? current : savedTemplates.find((item) => item.id === initialTemplateId)?.id ?? savedTemplates[0]?.id ?? "");
      setPreviewGuestId((current) => guests.some((guest) => guest.id === current) ? current : guests[0]?.id ?? "");
    } catch (failure) {
      if (version === requestVersion.current) setError(failure instanceof Error ? failure.message : tx("loadError"));
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [eventId, initialTemplateId, tx]);

  const addGuest = async (form: Partial<Guest>, options?: { keepOpen?: boolean }) => {
    if (!eventId) throw new Error(tx("eventUnavailable"));
    const guest = await createGuest(eventId, form);
    setData((current) => current && current.event.id === eventId
      ? { ...current, guests: [guest, ...current.guests.filter((item) => item.id !== guest.id)] }
      : current);
    setPreviewGuestId(guest.id);
    setSelectedIds((current) => new Set(current).add(guest.id));
    setError("");
    setFeedback(tx("guestAdded"));
    if (!options?.keepOpen) setAddGuestOpen(false);
    showSuccess();
  };

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    return () => { active = false; requestVersion.current += 1; };
  }, [load]);

  useEffect(() => {
    const refreshAfterDashboardWrite = () => {
      if (document.visibilityState === "visible") void load(false);
    };
    window.addEventListener(DASHBOARD_DATA_CHANGED, refreshAfterDashboardWrite);
    return () => window.removeEventListener(DASHBOARD_DATA_CHANGED, refreshAfterDashboardWrite);
  }, [load]);

  const invitationByGuest = useMemo(() => new Map((data?.invitations ?? []).map((card) => [card.guest_id, card])), [data?.invitations]);
  useEffect(() => {
    queueMicrotask(() => {
      if (!initialGuestId || !data?.guests.some((guest) => guest.id === initialGuestId)) return;
      setPreviewGuestId(initialGuestId);
      if (!invitationByGuest.has(initialGuestId)) setSelectedIds((current) => new Set(current).add(initialGuestId));
    });
  }, [data, initialGuestId, invitationByGuest]);
  const templates = allTemplates(data?.templates ?? []);
  const template = templates.find((item) => item.id === templateId) ?? templates[0];
  const guests = data?.guests ?? [];
  const withoutCards = guests.filter((guest) => !invitationByGuest.has(guest.id));
  const sentCards = (data?.invitations ?? []).filter((card) => ["sent", "delivered"].includes(card.status) || Object.values(card.delivery_statuses ?? {}).some((status) => ["sent", "delivered"].includes(status ?? "")));
  const draftCards = (data?.invitations ?? []).filter((card) => !sentCards.some((sent) => sent.id === card.id));
  const matchingGuests = guests.filter((guest) => {
    const card = invitationByGuest.get(guest.id);
    const matchesFilter = filter === "all" || (filter === "without" ? !card : filter === "sent" ? card && sentCards.some((sent) => sent.id === card.id) : card && draftCards.some((draft) => draft.id === card.id));
    const term = query.trim().toLowerCase();
    return matchesFilter && (!term || `${guest.full_name} ${guest.phone ?? ""} ${guest.email ?? ""} ${card?.invitation_code ?? ""}`.toLowerCase().includes(term));
  });
  const selectedGuests = matchingGuests.filter((guest) => selectedIds.has(guest.id));
  const selectedWithoutCards = selectedGuests.filter((guest) => !invitationByGuest.has(guest.id));
  const selectedInvitations = selectedGuests.map((guest) => invitationByGuest.get(guest.id)).filter((card): card is Invitation => Boolean(card));
  const selectedSendable = selectedInvitations.filter((card) => retryableInvitationChannels(card, channel).length > 0);
  const previewGuest = guests.find((guest) => guest.id === previewGuestId);
  const previewCard = previewGuest ? invitationByGuest.get(previewGuest.id) : undefined;
  const previewTemplate = templates.find((item) => item.id === previewCard?.template_id) ?? template;
  const allVisibleSelected = matchingGuests.length > 0 && matchingGuests.every((guest) => selectedIds.has(guest.id));

  const toggleSelected = (id: string) => setSelectedIds((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const generate = async (guestIds: string[]) => {
    if (!template || !guestIds.length || operationLock.current) return;
    const safeIds = guestIds.filter((id) => !invitationByGuest.has(id));
    if (!safeIds.length) { setFeedback(tx("alreadyGenerated")); return; }
    operationLock.current = true;
    setBusy("generate"); setError(""); setFeedback(""); setCompleted(0);
    let created = 0;
    let done = 0;
    try {
      for (let start = 0; start < safeIds.length; start += GENERATION_BATCH_SIZE) {
        const batch = safeIds.slice(start, start + GENERATION_BATCH_SIZE);
        const result = await generateEventCards(eventId, { guest_ids: batch, template_id: template.id });
        created += result.created_count;
        done += batch.length;
        setCompleted(done);
      }
      await load(false);
      if (safeIds[0]) setPreviewGuestId(safeIds[0]);
      setSelectedIds((current) => new Set([...current].filter((id) => !safeIds.includes(id))));
      setFeedback(`${created} ${tx(created === 1 ? "generatedOne" : "generated")}`);
    } catch (failure) {
      await load(false);
      setError(failure instanceof Error ? failure.message : tx("generateError"));
    } finally {
      operationLock.current = false;
      setBusy(null);
    }
  };

  const send = async () => {
    if (!selectedSendable.length || operationLock.current) return;
    operationLock.current = true; setBusy("send"); setError(""); setFeedback(""); setCompleted(0);
    try {
      const result = await sendInvitations(eventId, selectedSendable, channel, (progress) => setCompleted(progress.sent + progress.failed + progress.partial + progress.tested + progress.unknown + progress.skipped));
      setFeedback(result);
      await load(false);
    } catch (failure) {
      await load(false);
      setError(failure instanceof Error ? failure.message : tx("sendError"));
    } finally { operationLock.current = false; setBusy(null); }
  };

  const downloadSelected = async () => {
    if (!selectedInvitations.length || operationLock.current) return;
    operationLock.current = true; setBusy("download"); setError(""); setFeedback(""); setCompleted(0);
    try {
      for (const card of selectedInvitations) { await downloadCard(card); setCompleted((count) => count + 1); }
      setFeedback(`${selectedInvitations.length} ${tx(selectedInvitations.length === 1 ? "downloadedOne" : "downloaded")}`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : tx("downloadError")); }
    finally { operationLock.current = false; setBusy(null); }
  };

  const stats = [
    { label: tx("guests"), value: guests.length, icon: Users },
    { label: tx("cardsReady"), value: data?.invitations.length ?? 0, icon: CreditCard },
    { label: tx("withoutCards"), value: withoutCards.length, icon: Layers },
    { label: tx("sent"), value: sentCards.length, icon: Send },
  ];
  const workspaceEvents = events.length ? events : data ? [{
    id: data.event.id,
    title: data.event.title,
    category: "Custom Ceremony" as const,
    date: data.event.event_date,
    venue: data.event.venue,
    status: data.event.status === "draft" ? "Draft" as const : data.event.status === "completed" ? "Completed" as const : "Active" as const,
    guestCount: guests.length,
    sentCount: sentCards.length,
    rsvpCount: guests.filter((guest) => guest.rsvp_status === "accepted").length,
    checkedInCount: 0,
    invitationCount: data.invitations.length,
    testedCount: 0,
  }] : [];
  const workspaceTabs = [
    { key: "overview", label: tx("title") },
    { key: "guests", label: tx("guestListTab") },
    { key: "send", label: tx("sendInvitesTab") },
    { key: "rsvp", label: "RSVP" },
    { key: "contributions", label: tx("contributionsTab") },
  ];
  const selectWorkspaceTab = (key: string) => {
    if (key === "send") {
      router.push(`/dashboard?view=send&event=${encodeURIComponent(eventId)}`);
      return;
    }
    setWorkspaceTab(key);
    const section = key === "overview" ? "" : `&section=${encodeURIComponent(key)}`;
    router.replace(`/dashboard?view=cards&event=${encodeURIComponent(eventId)}${section}`);
  };

  return <div className="card-management">
    {!embedded && <header className="cm-heading"><div><p className="cm-eyebrow">{tx("eyebrow")}</p><h1>{tx("title")}</h1><p className="cm-muted">{tx("subtitle")}</p></div></header>}
    {!eventId ? <section className="card-base cm-empty"><Layers size={36} /><h2>{tx("noEvent")}</h2><Link className="btn-gold cm-button" href="/dashboard?view=create-event"><Plus size={17} />{tx("createEvent")}</Link></section>
      : loading ? <div className="card-base cm-empty" role="status"><ApexLoader variant="inline" size={40} /><p>{tx("loading")}</p></div>
      : error && !data ? <div className="card-base cm-empty" role="alert"><h2>{tx("loadError")}</h2><p>{error}</p><button className="btn-outline cm-button" onClick={() => void load()}>{tx("retry")}</button></div>
      : data && <>
        <section className="card-base cm-event-context"><div className="cm-event-context-copy"><strong>{data.event.title}</strong><p><CalendarDays size={14} aria-hidden="true" />{formatDate(data.event.event_date)}{data.event.venue && <><span aria-hidden="true">·</span><MapPin size={14} aria-hidden="true" />{data.event.venue}</>}</p></div>{events.length > 0 && <label className="cm-event-picker"><span className="cm-sr-only">{tx("event")}</span><select value={eventId} onChange={(e) => router.push(`/dashboard?view=cards&event=${encodeURIComponent(e.target.value)}`)}>{!events.some((item) => item.id === eventId) && <option value={eventId}>{data.event.title}</option>}{events.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}</section>
        <nav className="cm-workspace-tabs" aria-label={tx("workspaceTabs")}>{workspaceTabs.map((item) => <button key={item.key} type="button" aria-current={workspaceTab === item.key ? "page" : undefined} className={workspaceTab === item.key ? "cm-workspace-tab-active" : ""} onClick={() => selectWorkspaceTab(item.key)}>{item.label}</button>)}</nav>
        {workspaceTab === "guests" || workspaceTab === "rsvp" ? <GuestListView key={`${eventId}-${workspaceTab}`} events={workspaceEvents} initialEventId={eventId} initialFilter="all" rsvpOnly={workspaceTab === "rsvp"} showEventContext={false} />
          : workspaceTab === "contributions" ? <ContributionsView key={eventId} events={workspaceEvents} initialEventId={eventId} />
          : <>
        <div className="cm-stats">{stats.map(({ label, value, icon: Icon }) => <div className="card-base cm-stat" key={label}><span className="cm-stat-icon"><Icon size={20} /></span><div><span className="cm-muted">{label}</span><strong>{value}</strong></div></div>)}</div>
        {error && <p className="card-base bulk-feedback" role="alert">{error}</p>}{feedback && <p className="card-base cm-feedback" role="status">{feedback}</p>}
        <div className="cm-workspace"><section className="card-base cm-library">
          <div className="cm-section-heading"><div><h2>{tx("guestCards")}</h2><p className="cm-muted">{tx("guestSubtitle")}</p></div><span className="cm-chip">{matchingGuests.length}</span></div>
          <div className="cm-toolbar cm-unified-toolbar"><div className="cm-filters" aria-label={tx("filters")}>{([{ value: "all", label: tx("allGuests") }, { value: "without", label: tx("withoutCards") }, { value: "drafts", label: tx("drafts") }, { value: "sent", label: tx("sent") }] as const).map((item) => <button key={item.value} aria-pressed={filter === item.value} className={filter === item.value ? "cm-filter-active" : ""} onClick={() => setFilter(item.value)}>{item.label}</button>)}</div><SearchInput className="cm-search" ariaLabel={tx("searchGuests")} placeholder={tx("searchGuests")} value={query} onChange={setQuery} /></div>
          <div className="cm-bulk-actions"><label className="cm-select-all"><input type="checkbox" checked={allVisibleSelected} onChange={() => setSelectedIds((current) => { const next = new Set(current); if (allVisibleSelected) matchingGuests.forEach((guest) => next.delete(guest.id)); else matchingGuests.forEach((guest) => next.add(guest.id)); return next; })} />{tx("selectAll")} ({matchingGuests.length})</label><span className="cm-muted">{selectedIds.size} {tx("selected")}</span><select aria-label={tx("deliveryChannel")} value={channel} disabled={busy !== null} onChange={(e) => setChannel(e.target.value as InvitationDispatchMode)}>{INVITATION_CHANNEL_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select><button className="btn-gold cm-button" disabled={busy !== null || selectedWithoutCards.length === 0 || !template} onClick={() => void generate(selectedWithoutCards.map((guest) => guest.id))}>{busy === "generate" ? <ApexLoader variant="inline" size={20} /> : <Wand2 size={16} />}{busy === "generate" ? `${tx("generating")} ${completed}/${selectedWithoutCards.length}` : `${tx("generate")} (${selectedWithoutCards.length})`}</button><button className="btn-outline cm-button" disabled={busy !== null || selectedSendable.length === 0} onClick={() => void send()}>{busy === "send" ? <ApexLoader variant="inline" size={20} /> : <Send size={16} />}{busy === "send" ? `${tx("sending")} ${completed}/${selectedSendable.length}` : `${tx("send")} (${selectedSendable.length})`}</button><button className="btn-outline cm-button" disabled={busy !== null || selectedInvitations.length === 0} onClick={() => void downloadSelected()}>{busy === "download" ? <ApexLoader variant="inline" size={20} /> : <Download size={16} />}{busy === "download" ? `${tx("downloading")} ${completed}/${selectedInvitations.length}` : `${tx("download")} (${selectedInvitations.length})`}</button></div>
          {!template && guests.length > 0 && <p className="cm-inline-note" role="status">{tx("needDesign")}</p>}
          {matchingGuests.length === 0 ? (
            guests.length === 0 ? (
              <div className="cm-empty">
                <Users size={28} aria-hidden="true" />
                <h3>{language === "sw" ? "Tukio lako liko tayari!" : "Your event is ready!"}</h3>
                <p>{language === "sw" ? "Ongeza wageni ili uanze kutengeneza mialiko binafsi." : "Add guests to start creating personalized invitations."}</p>
                <div className="cm-empty-actions">
                  <button type="button" className="btn-gold cm-button" onClick={() => setAddGuestOpen(true)}>
                    <Plus size={16} aria-hidden="true" />{tx("addFirstGuest")}
                  </button>
                  <Link className="btn-outline cm-button" href={`/dashboard?view=guests&event=${encodeURIComponent(eventId)}`}>
                    {language === "sw" ? "Ingiza wageni kutoka CSV" : "Import guests from CSV"}
                  </Link>
                </div>
              </div>
            ) : (
              <div className="cm-empty">
                <Search size={28} aria-hidden="true" />
                <h3>{tx("noMatches")}</h3>
                <p>{language === "sw" ? "Badilisha utafutaji au kichujio ili uone wageni." : "Try another search or filter to find guests."}</p>
              </div>
            )
          ) : (
            <div className="cm-card-list cm-guest-card-list">
              {matchingGuests.map((guest) => {
                const card = invitationByGuest.get(guest.id);
                const isSent = Boolean(card && sentCards.some((item) => item.id === card.id));
                return (
                  <div className={`cm-card-row cm-guest-row ${previewGuestId === guest.id ? "cm-card-row-selected" : ""}`} key={guest.id}>
                    <input type="checkbox" aria-label={`${tx("selectGuest")} ${guest.full_name}`} checked={selectedIds.has(guest.id)} disabled={busy !== null} onChange={() => toggleSelected(guest.id)} />
                    <button type="button" className="cm-guest-main" onClick={() => setPreviewGuestId(guest.id)}>
                      <span className="cm-avatar">{guest.full_name.slice(0, 1).toUpperCase()}</span>
                      <span className="cm-card-person"><strong>{guest.full_name}</strong><small>{[guest.phone || guest.email || guest.category || tx("guest"), card?.invitation_code].filter(Boolean).join(" · ")}</small></span>
                      <span className="cm-card-status">{card ? isSent ? tx("sentStatus") : tx("draftStatus") : tx("withoutCards")}</span>
                    </button>
                    {!card && <button type="button" className="cm-inline-generate" disabled={busy !== null || !template} onClick={() => void generate([guest.id])}><Wand2 size={15} />{tx("generateOne")}</button>}
                  </div>
                );
              })}
            </div>
          )}
        </section>
        <aside className="card-base cm-preview"><div className="cm-section-heading"><div><p className="cm-eyebrow">{tx("previewEyebrow")}</p><h2>{previewCard ? tx("selectedCard") : tx("personalizedPreview")}</h2></div></div><div className="cm-preview-canvas"><InvitationCardPreview event={data.event} guest={previewGuest} template={previewTemplate} code={previewCard?.invitation_code} message={previewCard?.customized_text} invitation={previewCard} allowDownload={Boolean(previewCard)} /></div><p className="cm-muted cm-preview-caption">{previewGuest?.full_name ?? tx("selectGuestPreview")} · {previewTemplate?.name ?? tx("noDesign")}</p>{templates.length > 1 && <label className="bulk-design-select"><span className="cm-muted">{tx("savedDesign")}</span><select value={template?.id ?? ""} onChange={(e) => setTemplateId(e.target.value)}>{templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}{busy === "generate" && <div className="bulk-progress" role="status"><progress value={completed} max={Math.max(selectedWithoutCards.length, 1)} /><span>{completed} / {selectedWithoutCards.length} {tx("cardsReady")}</span></div>}</aside>
        </div>
        </>
        }</>}
    {data && <GuestDialog
      open={addGuestOpen}
      onOpenChange={setAddGuestOpen}
      guest={null}
      eventName={data.event.title}
      onSave={addGuest}
    />}
  </div>;
}
