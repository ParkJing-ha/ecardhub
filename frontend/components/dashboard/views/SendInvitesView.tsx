"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getGuests,
  getInvitations,
  sendInvitations,
  InvitationDispatchError,
  type Guest,
  type Invitation,
  type InvitationDispatchProgress,
} from "@/lib/data";
import { INVITATION_CHANNEL_OPTIONS } from "@/lib/constants";
import { retryableInvitationChannels, type InvitationDispatchMode } from "@/lib/invitation-delivery";
import { DASHBOARD_DATA_CHANGED } from "@/lib/dashboard-updates";
import type { Event as DashboardEvent } from "../types";
import { ApexLoader } from "@/components/ApexLoader";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { CalendarDays, Mail, MessageCircle, Send, Smartphone, Users } from "lucide-react";
import styles from "./SendInvitesView.module.css";

type Audience = "all" | "pending" | "accepted";
type DialogState = "sending" | "success" | "failure" | null;
const emptyProgress: InvitationDispatchProgress = {
  total: 0, sent: 0, partial: 0, failed: 0, unknown: 0, tested: 0, skipped: 0,
  remaining: 0, failedIds: [], results: [],
};

function formatCount(template: string, values: Record<string, number>) {
  return Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{${key}}`, String(value)), template);
}

export function SendInvitesView({ events, initialEventId }: { events: DashboardEvent[]; initialEventId?: string | null }) {
  const { language, t } = useAppPreferences();
  const [selectedEventId, setSelectedEventId] = useState(
    () => events.find((event) => event.id === initialEventId)?.id ?? events[0]?.id ?? "",
  );
  const [channel, setChannel] = useState<InvitationDispatchMode>("sms");
  const [audience, setAudience] = useState<Audience>("all");
  const [guests, setGuests] = useState<Guest[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loadedEventId, setLoadedEventId] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [sessionIssue, setSessionIssue] = useState<"expired" | "unavailable" | null>(null);
  const authenticationRequired = sessionIssue === "expired";
  const [dialogState, setDialogState] = useState<DialogState>(null);
  const [progress, setProgress] = useState(emptyProgress);
  const [retryTargets, setRetryTargets] = useState<Invitation[]>([]);
  const [displayCount, setDisplayCount] = useState(0);
  const displayCountRef = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const loadVersion = useRef(0);

  useEffect(() => {
    queueMicrotask(() => {
      setSelectedEventId((current) => events.some((event) => event.id === current)
        ? current
        : events.find((event) => event.id === initialEventId)?.id ?? events[0]?.id ?? "");
    });
  }, [events, initialEventId]);

  const loadData = useCallback(async (): Promise<Invitation[] | null> => {
    const version = ++loadVersion.current;
    setErrorMessage("");
    if (!selectedEventId) {
      setGuests([]);
      setInvitations([]);
      setLoadedEventId("");
      setLoading(false);
      return [];
    }
    try {
      setLoading(true);
      const [nextGuests, nextInvitations] = await Promise.all([
        getGuests(selectedEventId),
        getInvitations(selectedEventId),
      ]);
      if (version !== loadVersion.current) return null;
      setGuests(nextGuests);
      setInvitations(nextInvitations);
      setLoadedEventId(selectedEventId);
      return nextInvitations;
    } catch (error) {
      if (version !== loadVersion.current) return null;
      setLoadedEventId("");
      setErrorMessage(error instanceof Error ? error.message : "Unable to load invitation cards.");
      return null;
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    queueMicrotask(loadData);
    return () => { loadVersion.current += 1; };
  }, [loadData]);

  useEffect(() => {
    const refreshAfterWrite = () => {
      if (document.visibilityState === "visible") void loadData();
    };
    window.addEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
    return () => window.removeEventListener(DASHBOARD_DATA_CHANGED, refreshAfterWrite);
  }, [loadData]);

  const channelCopy: Record<InvitationDispatchMode, { label: string; description: string }> = {
    sms: { label: t(language, "sendInvites", "smsLabel"), description: t(language, "sendInvites", "smsDescription") },
    whatsapp: { label: t(language, "sendInvites", "whatsappLabel"), description: t(language, "sendInvites", "whatsappDescription") },
    email: { label: t(language, "sendInvites", "emailLabel"), description: t(language, "sendInvites", "emailDescription") },
    sms_whatsapp: { label: t(language, "sendInvites", "smsWhatsappLabel"), description: t(language, "sendInvites", "smsWhatsappDescription") },
    all: { label: t(language, "sendInvites", "allChannelsLabel"), description: t(language, "sendInvites", "allChannelsDescription") },
  };
  const selectedEvent = events.find((event) => event.id === selectedEventId);
  const channelIcon = channel === "whatsapp" ? MessageCircle : channel === "email" ? Mail : Smartphone;
  const ChannelIcon = channelIcon;
  const readyCardsByAudience = useMemo(() => {
    const cards: Record<Audience, Invitation[]> = { all: [], pending: [], accepted: [] };
    if (loadedEventId !== selectedEventId) return cards;
    const guestById = new Map(guests.map((guest) => [guest.id, guest]));
    for (const invitation of invitations) {
      if (!retryableInvitationChannels(invitation, channel).length) continue;
      const guest = guestById.get(invitation.guest_id);
      if (!guest) continue;
      cards.all.push(invitation);
      if (guest.rsvp_status === "pending") cards.pending.push(invitation);
      if (guest.rsvp_status === "accepted") cards.accepted.push(invitation);
    }
    return cards;
  }, [guests, invitations, loadedEventId, selectedEventId, channel]);
  const dispatchTargets = readyCardsByAudience[audience];
  const canSend = Boolean(selectedEventId) && !loading && !sending && dispatchTargets.length > 0;

  useEffect(() => {
    const target = dispatchTargets.length;
    if (dialogState) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const frame = requestAnimationFrame(() => {
        displayCountRef.current = target;
        setDisplayCount(target);
      });
      return () => cancelAnimationFrame(frame);
    }
    const from = displayCountRef.current;
    if (from === target) return;
    const startedAt = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const amount = Math.min(1, (now - startedAt) / 420);
      const eased = 1 - (1 - amount) ** 3;
      const next = Math.round(from + (target - from) * eased);
      displayCountRef.current = next;
      setDisplayCount(next);
      if (amount < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [dispatchTargets.length, dialogState]);

  useEffect(() => {
    if (!dialogState) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = dialog.querySelector<HTMLElement>("button:not(:disabled)");
    (focusable ?? dialog).focus();
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (dialogState !== "sending") setDialogState(null);
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled), [href], select:not(:disabled), [tabindex]:not([tabindex='-1'])"));
      if (!items.length) { event.preventDefault(); dialog.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog.addEventListener("keydown", trapFocus);
    return () => dialog.removeEventListener("keydown", trapFocus);
  }, [dialogState]);

  const handleSend = async (targets: Invitation[] = dispatchTargets) => {
    if (!selectedEventId || !targets.length || sending) return;
    setSending(true);
    setRetryTargets([]);
    setDialogState("sending");
    setMessage("");
    setErrorMessage("");
    setSessionIssue(null);
    setProgress({ ...emptyProgress, total: targets.length, remaining: targets.length });
    try {
      const summary = await sendInvitations(selectedEventId, targets, channel, setProgress);
      await loadData();
      setMessage(summary);
      setDialogState("success");
    } catch (error) {
      const failedProgress = error instanceof InvitationDispatchError
        ? error.progress
        : { ...emptyProgress, total: targets.length, unknown: targets.length, failedIds: targets.map((item) => item.id) };
      setProgress(failedProgress);
      const rejectedBeforeDispatch = error instanceof InvitationDispatchError && (error.status === 401 || error.status === 403 || error.authRefreshFailed);
      // Auth rejection leaves these requests untouched; an authenticated reload would fail too.
      // Other errors require current server states before allowing a safe retry.
      const refreshedInvitations = rejectedBeforeDispatch ? null : await loadData();
      const retryIds = new Set(rejectedBeforeDispatch ? error.unattemptedIds : failedProgress.failedIds);
      setRetryTargets((rejectedBeforeDispatch ? targets : refreshedInvitations ?? []).filter((invitation) =>
        retryIds.has(invitation.id) && retryableInvitationChannels(invitation, channel).length > 0,
      ));
      const needsAuthentication = error instanceof InvitationDispatchError && error.status === 401;
      setSessionIssue(needsAuthentication ? "expired" : error instanceof InvitationDispatchError && error.authRefreshFailed ? "unavailable" : null);
      setErrorMessage(needsAuthentication
        ? language === "sw"
          ? "Kipindi chako cha kuingia kimeisha. Ingia tena ili kuendelea kutuma. Mialiko iliyobaki haijatumwa."
          : "Your session has expired. Sign in again to continue sending. The remaining invitations were not sent."
        : error instanceof InvitationDispatchError && error.authRefreshFailed
          ? language === "sw"
            ? "Uhakiki wa kipindi chako haupatikani kwa sasa. Jaribu tena baada ya muda mfupi. Utumaji uliobaki haujajaribiwa."
            : "Your session could not be verified right now. Try again shortly. The remaining sends were not attempted."
        : error instanceof Error ? error.message : "Unable to send invitation cards.");
      setDialogState("failure");
    } finally {
      setSending(false);
    }
  };

  const disabledReason = loading
    ? t(language, "sendInvites", "disabledLoading")
    : sending
      ? t(language, "sendInvites", "disabledSending")
    : !selectedEventId
      ? t(language, "sendInvites", "disabledNoEvent")
      : dispatchTargets.length === 0
        ? t(language, "sendInvites", "disabledNoCards")
        : "";
  const completedCount = progress.total - progress.remaining;
  const progressValue = progress.total ? completedCount / progress.total : 0;
  const outcomeLabels: Record<string, string> = language === "sw" ? {
    sent: "Zimetumwa", partial: "Baadhi ya njia zimetumwa", failed: "Zimeshindwa",
    unknown: "Zinasubiri uthibitisho", tested: "Majaribio tu", skipped: "Tayari zimetumwa",
    remaining: "Hazijajaribiwa", sending: "Zinatuma", queued: "Zinasubiri kutumwa",
  } : {
    sent: "Sent", partial: "Partially sent", failed: "Failed", unknown: "Awaiting confirmation",
    tested: "Test only", skipped: "Already sent", remaining: "Not attempted", sending: "Sending", queued: "Queued",
  };
  const outcomeCounts = (["sent", "partial", "failed", "unknown", "tested", "skipped", "remaining"] as const)
    .filter((status) => status === "sent" || progress[status] > 0)
    .map((status) => ({ status, label: outcomeLabels[status], count: progress[status] }));
  const progressSummary = outcomeCounts.map(({ label, count }) => `${label}: ${count}`).join(" · ");
  const attentionResults = progress.results.filter((result) => result.status !== "sent" && result.status !== "skipped").slice(0, 10);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{language === "sw" ? "UTUMAJI WA MIALIKO" : "INVITATION DELIVERY"}</p>
          <h1>{t(language, "sendInvites", "title")}</h1>
          <p className={styles.subtitle}>{t(language, "sendInvites", "subtitle")}</p>
        </div>
        <Link className={styles.manageLink} href={`/dashboard?view=cards&event=${encodeURIComponent(selectedEventId)}`}>
          {t(language, "sendInvites", "manageCards")}
        </Link>
      </header>

      <section className={`card-base ${styles.eventContext}`} aria-label={t(language, "sendInvites", "event")}>
        <div className={styles.eventIdentity}>
          <span className={styles.contextIcon}><CalendarDays size={19} aria-hidden="true" /></span>
          <div className={styles.eventCopy}>
            <span className={styles.contextLabel}>{t(language, "sendInvites", "event")}</span>
            <strong>{selectedEvent?.title ?? t(language, "sendInvites", "eventUnavailable")}</strong>
            {selectedEvent && <span className={styles.eventMeta}>{selectedEvent.date}{selectedEvent.venue ? ` · ${selectedEvent.venue}` : ""}</span>}
          </div>
        </div>
        <label className={styles.eventPicker}>
          <span>{t(language, "sendInvites", "event")}</span>
          <select value={selectedEventId} disabled={Boolean(sending || events.length === 0)} onChange={(event) => {
              setSelectedEventId(event.target.value);
              setMessage("");
              setErrorMessage("");
            }}>
              {events.length === 0 && <option value="">{t(language, "sendInvites", "noEvents")}</option>}
              {events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
            </select>
        </label>
      </section>

      <section className={`card-base ${styles.deliveryWorkspace}`}>
        <div className={styles.deliveryHeader}>
          <div className={styles.deliveryTitle}>
            <span className={styles.workspaceIcon}><Users size={20} aria-hidden="true" /></span>
            <div><h2>{t(language, "sendInvites", "audienceTitle")}</h2><p>{t(language, "sendInvites", "audienceDescription")}</p></div>
          </div>
          <label className={styles.channelPicker}>
            <span><ChannelIcon size={15} aria-hidden="true" />{t(language, "sendInvites", "deliveryChannel")}</span>
            <select value={channel} disabled={sending} onChange={(event) => {
              setChannel(event.target.value as InvitationDispatchMode);
              setMessage("");
              setErrorMessage("");
            }}>
              {INVITATION_CHANNEL_OPTIONS.map((item) => <option key={item.value} value={item.value}>{channelCopy[item.value].label}</option>)}
            </select>
            <small>{channelCopy[channel].description}</small>
          </label>
        </div>
        <div className={styles.audiences} role="group" aria-label={t(language, "sendInvites", "audienceTitle")}>
          {[
            { value: "all" as const, label: t(language, "sendInvites", "allGuests") },
            { value: "pending" as const, label: t(language, "sendInvites", "pendingRsvp") },
            { value: "accepted" as const, label: t(language, "sendInvites", "acceptedOnly") },
          ].map((option) => (
            <button key={option.value} type="button" disabled={sending} aria-pressed={audience === option.value} className={audience === option.value ? styles.audienceActive : ""} onClick={() => setAudience(option.value)}>
              <span>{option.label}</span><strong>{readyCardsByAudience[option.value].length}</strong>
            </button>
          ))}
        </div>
        {!loading && !errorMessage && dispatchTargets.length === 0 && selectedEventId && (
          <p className={styles.noCards}>
            {t(language, "sendInvites", "noCards")} {" "}
            <Link href={`/dashboard?view=cards&event=${encodeURIComponent(selectedEventId)}`}>{t(language, "sendInvites", "manageCards")}</Link>
          </p>
        )}
        {message && <p role="status" className={styles.inlineSuccess}>{message}</p>}
        {errorMessage && !dialogState && <p role="alert" className={styles.inlineError}>{errorMessage}</p>}
        <div className={styles.sendFooter}>
          <div className={styles.sendSummary}>
            <span className={styles.sendIcon}><Send size={19} aria-hidden="true" /></span>
            <div><span>{t(language, "sendInvites", "cardsToSend")}</span><strong aria-live="polite">{loading ? "…" : displayCount}</strong></div>
          </div>
          <p className={styles.sendHelp}>{t(language, "sendInvites", "sendHelp")}</p>
          <button type="button" className={styles.submitButton} disabled={!canSend} aria-describedby={!canSend ? "send-disabled-reason" : undefined} onClick={() => void handleSend()}>
            {sending && <ApexLoader variant="inline" size={24} />}
            {sending ? t(language, "sendInvites", "sending") : dispatchTargets.length === 1
              ? t(language, "sendInvites", "sendOne")
              : formatCount(t(language, "sendInvites", "sendCount"), { count: dispatchTargets.length })}
          </button>
          {!canSend && <p id="send-disabled-reason" className={styles.disabledReason}>{disabledReason}</p>}
        </div>
      </section>

      {dialogState && (
        <div className={styles.overlay}>
          <div ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-busy={sending} aria-labelledby="send-dialog-title" aria-describedby="send-dialog-description" tabIndex={-1}>
            {dialogState === "sending" ? (
              <>
                <h2 id="send-dialog-title">{t(language, "sendInvites", "progressTitle")}</h2>
                <p id="send-dialog-description" className={styles.dialogDescription}>{t(language, "sendInvites", "progressDescription")}</p>
                <div className={styles.loader}><ApexLoader variant="inline" size={66} /></div>
                <p className={styles.remaining} aria-live="polite" aria-atomic="true">
                  {formatCount(t(language, "sendInvites", "remaining"), { count: progress.remaining })}
                </p>
                <div className={styles.progressTrack} role="progressbar" aria-label={t(language, "sendInvites", "progressLabel")} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={completedCount}>
                  <div className={styles.progressFill} style={{ transform: `scaleX(${progressValue})` }} />
                </div>
                <div className={styles.counts} aria-live="polite">
                  {outcomeCounts.filter(({ status }) => status !== "remaining").map(({ status, label, count }) => (
                    <div key={status} className={styles.countCard}>
                      <span className={styles.countLabel}>{label}</span>
                      <span className={`${styles.countValue} ${status === "failed" ? styles.countFailed : ""}`}>{count}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : dialogState === "success" ? (
              <>
                <div className={styles.successMark}><ApexLoader variant="success" size={116} label={t(language, "sendInvites", "successTitle")} busy={false} /></div>
                <h2 id="send-dialog-title" style={{ textAlign: "center" }}>{t(language, "sendInvites", "successTitle")}</h2>
                <p id="send-dialog-description" className={styles.successText}>
                  {progressSummary}
                </p>
                <div className={styles.actions}>
                  <button type="button" className={styles.retryButton} onClick={() => setDialogState(null)}>{t(language, "sendInvites", "done")}</button>
                </div>
              </>
            ) : (
              <>
                <h2 id="send-dialog-title">{authenticationRequired
                  ? language === "sw" ? "Ingia tena kuendelea" : "Sign in to continue"
                  : language === "sw" ? "Pitia matokeo ya utumaji" : "Review delivery results"}</h2>
                <p id="send-dialog-description" className={styles.errorText} role="alert">
                  {progressSummary}
                  {errorMessage && <><br />{errorMessage}</>}
                </p>
                {attentionResults.length > 0 && (
                  <ul style={{ margin: "0 0 16px", paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
                    {attentionResults.map((result) => (
                      <li key={result.id}>
                        <strong>{invitations.find((invitation) => invitation.id === String(result.id))?.guest_name || `#${result.id}`}</strong>
                        {": "}{result.channels?.length
                          ? result.channels.map((item) => `${item.channel === "whatsapp" ? "WhatsApp" : item.channel === "sms" ? "SMS" : "Email"}: ${outcomeLabels[item.delivery_status || item.status] || item.delivery_status || item.status}${item.error ? ` (${item.error})` : ""}`).join(" · ")
                          : result.error || outcomeLabels[result.status] || result.status}
                      </li>
                    ))}
                  </ul>
                )}
                <div className={styles.actions}>
                  <button type="button" className={styles.dialogButton} onClick={() => setDialogState(null)}>{t(language, "sendInvites", "close")}</button>
                  {authenticationRequired && (
                    <Link className={styles.retryButton} href={`/auth?next=${encodeURIComponent(`/dashboard?view=send&event=${selectedEventId}`)}`}>
                      {language === "sw" ? "Ingia tena" : "Sign in again"}
                    </Link>
                  )}
                  {(retryTargets.length > 0 || !sessionIssue) && (
                    <button type="button" className={styles.retryButton} disabled={!retryTargets.length || sending} onClick={() => void handleSend(retryTargets)}>
                      {retryTargets.length
                        ? `${language === "sw" ? "Jaribu njia zilizobaki" : "Retry remaining channels"} (${retryTargets.length})`
                        : language === "sw" ? "Hakuna njia zilizo tayari kujaribiwa tena" : "No channels are ready to retry"}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
