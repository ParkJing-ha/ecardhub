// Shared constants + helpers used across the event pages.
// Template-related constants live in ./templates.ts.

export const CHECKPOINTS = ["Entrance", "Food", "Drinks", "VIP Area"];
export const GUEST_CATEGORIES = ["Single", "Double/Couple", "VIP"];
export const PAYMENT_METHODS = [
  "M-Pesa",
  "Airtel Money",
  "Mixx by Yas",
  "Card",
];
export const INVITATION_CHANNEL_OPTIONS = [
  { value: "sms", label: "SMS", description: "Send the event text details by normal SMS only." },
  { value: "whatsapp", label: "WhatsApp only", description: "Send the generated invitation card and two RSVP buttons on WhatsApp. Guests can accept or decline directly from the message." },
  { value: "email", label: "Email", description: "Send the generated invitation card and event details by email." },
  { value: "sms_whatsapp", label: "SMS + WhatsApp", description: "Send the event text details by SMS, plus the generated card and two RSVP buttons on WhatsApp." },
  { value: "all", label: "All (SMS + WhatsApp + Email)", description: "Send the event details by SMS, the generated card and RSVP buttons on WhatsApp, and the generated card by email." },
] as const;

export const DISPATCH_CHANNELS = INVITATION_CHANNEL_OPTIONS.map(({ label }) => label);

export function formatDate(
  value?: string | null,
  opts?: Intl.DateTimeFormatOptions,
): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString(
      "en-GB",
      opts || { day: "numeric", month: "short", year: "numeric" },
    );
  } catch {
    return value;
  }
}

export function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return value;
  }
}
