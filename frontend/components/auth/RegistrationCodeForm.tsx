"use client";

import { useCallback, useEffect, useState } from "react";
import { Check } from "lucide-react";
import styles from "./AuthLayout.module.css";
import type { RegistrationVerification } from "@/lib/registration-verification";

type Channel = "email" | "sms";

export default function RegistrationCodeForm({ initial, sw, onVerified, onCancel }: {
  initial: RegistrationVerification;
  sw: boolean;
  onVerified: () => void;
  onCancel: () => void;
}) {
  const [state, setState] = useState(initial);
  const [codes, setCodes] = useState({ email: "", sms: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [restart, setRestart] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [expiresAt, setExpiresAt] = useState(() => Date.now() + initial.expires_in * 1000);
  const [resendAt, setResendAt] = useState(() => ({ email: Date.now() + initial.resend_after.email * 1000, sms: Date.now() + initial.resend_after.sms * 1000 }));
  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = remaining === 0;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const updateState = useCallback((data: RegistrationVerification) => {
    const time = Date.now();
    setNow(time);
    setState(data);
    setExpiresAt(time + data.expires_in * 1000);
    setResendAt({ email: time + data.resend_after.email * 1000, sms: time + data.resend_after.sms * 1000 });
  }, []);

  const act = useCallback(async (action: "verify" | "resend" | "cancel", channel?: Channel) => {
    if (busy || (action === "verify" && (!channel || !/^[0-9]{6}$/.test(codes[channel])))) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/auth/register/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, code: channel ? codes[channel] : undefined }),
      });
      const data = await response.json();
      if (action === "cancel") { onCancel(); return; }
      if (!response.ok) {
        if (data.restart_required === true) setRestart(true);
        if (response.status === 429 && channel) {
          const wait = Number(response.headers.get("retry-after")) || 60;
          const time = Date.now();
          setResendAt((current) => ({ ...current, [channel]: time + wait * 1000 }));
          setNow(time);
        }
        throw new Error(data.detail || data.error || (sw ? "Code haijathibitishwa." : "Unable to verify this code."));
      }
      if (data.registration_complete === true) { onVerified(); return; }
      if (data.requires_verification !== true) throw new Error(sw ? "Ombi halijakamilika. Jaribu tena." : "The request could not be completed. Try again.");
      updateState(data);
      if (channel) setCodes((current) => ({ ...current, [channel]: "" }));
      if (action === "resend" && channel && data[`${channel}_delivered`] === true) {
        setMessage(sw ? `Code mpya imetumwa kwa ${channel === "email" ? "email" : "SMS"}.` : `A new ${channel === "email" ? "email" : "SMS"} code has been sent.`);
      }
    } catch (failure) {
      if (action === "cancel") onCancel();
      else setError(failure instanceof Error ? failure.message : (sw ? "Imeshindikana kuwasiliana na server." : "Unable to reach the server."));
    } finally { setBusy(false); }
  }, [busy, codes, onCancel, onVerified, sw, updateState]);

  return (
    <div className={styles.codeForm}>
      <h1 className={styles.codeTitle}>{sw ? "Thibitisha email na namba ya simu" : "Verify your email and phone number"}</h1>
      <p className={styles.codeDescription}>{sw ? "Weka code mbili tofauti za tarakimu 6. Akaunti itafunguliwa baada ya kuthibitisha email na simu zote mbili." : "Enter the two separate 6-digit codes. Your account is created after both your email and phone number are verified."}</p>
      <p role="status" className={styles.codeTimer}>{sw ? "Muda uliobaki" : "Time remaining"}: {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</p>
      {(["email", "sms"] as const).map((channel) => {
        const verified = state[`${channel}_verified`];
        const delivered = state[`${channel}_delivered`];
        const recipient = channel === "email" ? state.masked_email : state.masked_phone;
        const cooldown = Math.max(0, Math.ceil((resendAt[channel] - now) / 1000));
        const label = channel === "email" ? "Email" : "SMS";
        return <section key={channel} aria-label={`${label} verification`} className={styles.verificationGroup}>
          <h4>{label} · {recipient}</h4>
          {verified ? <p role="status" className={styles.verifiedText}><Check size={16} aria-hidden="true" />{sw ? "Imethibitishwa" : "Verified"}</p> : <form onSubmit={(event) => { event.preventDefault(); void act("verify", channel); }}>
            {!delivered && <p role="alert" className={styles.formError}>{sw ? `Code ya ${label} haijatumwa. Subiri muda wa kutuma tena, au rudi kurekebisha taarifa zako.` : `The ${label} code could not be sent. Retry after the countdown, or go back to correct your details.`}</p>}
            <label htmlFor={`registration-${channel}-code`}>{sw ? `Code ya ${label}` : `${label} verification code`}</label>
            <input id={`registration-${channel}-code`} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy || restart || expired || !delivered} value={codes[channel]} onChange={(event) => setCodes((current) => ({ ...current, [channel]: event.target.value.replace(/[^0-9]/g, "") }))} className={styles.codeInput} />
            <button type="submit" disabled={busy || restart || expired || !delivered || !/^[0-9]{6}$/.test(codes[channel])} className={styles.submitButton}>{sw ? `Thibitisha ${label}` : `Verify ${label}`}</button>
            <button type="button" disabled={busy || restart || expired || cooldown > 0} onClick={() => { void act("resend", channel); }} className={styles.textButton}>{sw ? `Tuma code nyingine ya ${label}` : `Resend ${label} code`}{cooldown > 0 ? ` (${cooldown}s)` : ""}</button>
          </form>}
        </section>;
      })}
      {(restart || expired) && <p role="alert" className={styles.formError}>{sw ? "Ombi hili limeisha. Rudi kuanza usajili tena." : "This request has expired. Go back to start registration again."}</p>}
      {error && <p role="alert" className={styles.formError}>{error}</p>}
      {message && <p role="status" className={styles.formStatus}>{message}</p>}
      <button type="button" disabled={busy} onClick={() => { void act("cancel"); }} className={styles.textButton}>{sw ? "Rudi kwenye usajili" : "Back to registration"}</button>
    </div>
  );
}
