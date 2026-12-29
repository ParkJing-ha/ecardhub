export type InvitationDeliveryChannel = "sms" | "whatsapp" | "email";
export type InvitationDispatchMode = InvitationDeliveryChannel | "sms_whatsapp" | "all";

const modeChannels: Record<string, readonly InvitationDeliveryChannel[]> = {
  sms: ["sms"],
  whatsapp: ["whatsapp"],
  email: ["email"],
  sms_whatsapp: ["sms", "whatsapp"],
  all: ["sms", "whatsapp", "email"],
  sms_whatsapp_email: ["sms", "whatsapp", "email"],
};

interface InvitationDeliveryState {
  channel: string;
  status: string;
  delivery_statuses?: Partial<Record<InvitationDeliveryChannel, string>>;
}

export function invitationDeliveryChannels(mode: string): readonly InvitationDeliveryChannel[] {
  return modeChannels[mode] ?? [];
}

/** Only missing, failed and test deliveries are safe to send again. */
export function retryableInvitationChannels(invitation: InvitationDeliveryState, mode: string): InvitationDeliveryChannel[] {
  return invitationDeliveryChannels(mode).filter((channel) => {
    const status = invitation.delivery_statuses
      ? invitation.delivery_statuses[channel]
      : invitationDeliveryChannels(invitation.channel).includes(channel) ? invitation.status : undefined;
    return status === undefined || ["draft", "failed", "tested"].includes(status);
  });
}

export interface InvitationChannelDispatchResult {
  channel: InvitationDeliveryChannel;
  status: string;
  delivery_status?: string;
  provider_message_id?: string;
  error?: string;
}

export interface InvitationDispatchResult {
  id: number | string;
  status: string;
  error?: string;
  channels?: InvitationChannelDispatchResult[];
}

/** A skipped send is complete only when every selected transport was already sent. */
export function invitationDispatchResultStatus(result: InvitationDispatchResult): string {
  if (result.status !== "skipped") return result.status;
  const statuses = result.channels?.map((channel) => channel.delivery_status) ?? [];
  if (!statuses.length) return "unknown";
  if (statuses.every((status) => status === "sent")) return "skipped";
  if (statuses.includes("sent")) return "partial";
  if (statuses.some((status) => status !== "failed" && status !== "tested")) return "unknown";
  if (statuses.includes("failed")) return "failed";
  return "tested";
}
