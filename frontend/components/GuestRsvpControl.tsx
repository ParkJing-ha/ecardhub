"use client";

import { useEffect, useState } from "react";
import { ApexLoader } from "@/components/ApexLoader";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { formatDateTime } from "@/lib/constants";
import { translate } from "@/lib/i18n";
import type { Guest } from "@/lib/data";

type RsvpStatus = Guest["rsvp_status"];
type RsvpGuest = Pick<Guest, "id" | "full_name" | "rsvp_status" | "rsvp_source" | "rsvp_updated_at" | "invitation_channel">;

export default function GuestRsvpControl({
  guest,
  saving = false,
  error,
  onChange,
}: {
  guest: RsvpGuest;
  saving?: boolean;
  error?: string;
  onChange: (status: RsvpStatus) => void | Promise<void>;
}) {
  const { language } = useAppPreferences();
  const [manualOverride, setManualOverride] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const text = (key: string) => translate(language, "rsvp", key);
  const isWhatsApp = guest.invitation_channel?.toLowerCase() === "whatsapp" || guest.rsvp_source === "whatsapp";
  const source = guest.rsvp_source ?? (isWhatsApp ? "whatsapp" : "manual");
  const status = guest.rsvp_status === "accepted" || guest.rsvp_status === "declined" ? guest.rsvp_status : "pending";
  const updatedAt = guest.rsvp_updated_at ? formatDateTime(guest.rsvp_updated_at) : "";
  const sourceTitle = updatedAt ? text("updatedAt").replace("{time}", updatedAt) : undefined;

  useEffect(() => {
    if (!error) {
      return;
    }
    const timeout = window.setTimeout(() => setDismissedError(error), 5000);
    return () => window.clearTimeout(timeout);
  }, [error]);

  const handleChange = async (next: RsvpStatus) => {
    if (next === status || saving) return;
    setDismissedError(null);
    try {
      await onChange(next);
      setAnnouncement(text("updated"));
    } catch {
      setAnnouncement("");
    }
  };

  return (
    <div className="grid min-w-[155px] gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`badge ${status === "accepted" ? "badge--success" : status === "declined" ? "badge--danger" : "badge--amber"}`}>{status === "accepted" ? text("accepted") : status === "declined" ? text("declined") : text("pending")}</span>
        <span title={sourceTitle} className="rounded-full border border-border px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{source === "whatsapp" ? text("whatsapp") : text("manual")}</span>
        {saving && <span role="status" aria-label={text("saving")}><ApexLoader variant="inline" size={18} /></span>}
      </div>
      {isWhatsApp && !manualOverride ? (
        <button type="button" disabled={saving} className="min-h-8 w-fit rounded-md px-2 text-xs font-semibold text-accent-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-60" onClick={() => { if (window.confirm(text("overrideConfirm"))) setManualOverride(true); }}>{text("override")}</button>
      ) : (
        <select
          aria-label={`${text("updateFor")} ${guest.full_name}`}
          value={status}
          disabled={saving}
          onChange={(event) => void handleChange(event.target.value as RsvpStatus)}
          className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-60"
        >
          <option value="pending">{text("pending")}</option>
          <option value="accepted">{text("accepted")}</option>
          <option value="declined">{text("declined")}</option>
        </select>
      )}
      {error && error !== dismissedError && <span role="alert" className="max-w-[180px] text-xs font-medium text-destructive">{error}</span>}
      <span role="status" aria-live="polite" className="sr-only">{announcement}</span>
    </div>
  );
}
