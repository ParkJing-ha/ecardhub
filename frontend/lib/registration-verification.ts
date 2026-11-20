export type RegistrationVerification = {
  requires_verification: true;
  masked_email: string;
  masked_phone: string;
  expires_in: number;
  email_verified: boolean;
  sms_verified: boolean;
  email_delivered: boolean;
  sms_delivered: boolean;
  resend_after: { email: number; sms: number };
};

/** Only these non-secret fields may leave the registration proxy. */
export function registrationMetadata(data: Record<string, unknown>): RegistrationVerification {
  const cooldowns = data.resend_after && typeof data.resend_after === "object"
    ? data.resend_after as Record<string, unknown> : {};
  return {
    requires_verification: true,
    masked_email: String(data.masked_email ?? ""),
    masked_phone: String(data.masked_phone ?? ""),
    expires_in: Math.max(0, Number(data.expires_in ?? 0)),
    email_verified: data.email_verified === true,
    sms_verified: data.sms_verified === true,
    email_delivered: data.email_delivered === true,
    sms_delivered: data.sms_delivered === true,
    resend_after: {
      email: Math.max(0, Number(cooldowns.email ?? 0)),
      sms: Math.max(0, Number(cooldowns.sms ?? 0)),
    },
  };
}
