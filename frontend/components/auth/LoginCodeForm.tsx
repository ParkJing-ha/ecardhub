"use client";

import { useEffect, useState } from "react";
import styles from "./AuthLayout.module.css";

export default function LoginCodeForm({ maskedEmail, initialCooldown, sw, onVerified, onCancel }: {
  maskedEmail: string;
  initialCooldown: number;
  sw: boolean;
  onVerified: () => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [resendAt, setResendAt] = useState(() => Date.now() + initialCooldown * 1000);
  const [now, setNow] = useState(() => Date.now());
  const cooldown = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const [restart, setRestart] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  function waitForResend(seconds: number) {
    setNow(Date.now());
    setResendAt(Date.now() + seconds * 1000);
  }

  async function act(action: "verify" | "resend" | "cancel") {
    if (busy || (action === "verify" && !/^[0-9]{6}$/.test(code))) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/auth/two-factor/login/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }),
      });
      const data = await response.json();
      if (action === "cancel") { onCancel(); return; }
      if (!response.ok) {
        if (data.restart_required) setRestart(true);
        if (response.status === 429) waitForResend(Number(response.headers.get("retry-after")) || 60);
        throw new Error(data.detail || data.error || (sw ? "Code haijathibitishwa." : "Unable to verify this code."));
      }
      setCode("");
      if (action === "verify") onVerified();
      else {
        waitForResend(Number(data.resend_after) || 60);
        setMessage(sw ? "Code mpya imetumwa kwenye email yako." : "A new code has been sent to your email.");
      }
    } catch (failure) {
      if (action === "cancel") onCancel();
      else setError(failure instanceof Error ? failure.message : "Unable to reach the server.");
    } finally { setBusy(false); }
  }

  return (
    <form className={styles.codeForm} onSubmit={(event) => { event.preventDefault(); void act("verify"); }}>
      <h1 className={styles.codeTitle}>{sw ? "Thibitisha kuingia" : "Verify your sign-in"}</h1>
      <p className={styles.codeDescription}>{sw ? `Weka code ya tarakimu 6 iliyotumwa kwa ${maskedEmail}. Inaisha dakika 10 tangu ulipoomba kuingia.` : `Enter the 6-digit code sent to ${maskedEmail}. It expires 10 minutes after your original sign-in request.`}</p>
      <label htmlFor="login-verification-code">{sw ? "Code ya uthibitisho" : "Verification code"}</label>
      <input id="login-verification-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} disabled={busy || restart} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))} className={styles.codeInput} />
      {error && <p role="alert" className={styles.formError}>{error}</p>}
      {message && <p role="status" className={styles.formStatus}>{message}</p>}
      <button type="submit" disabled={busy || restart || !/^[0-9]{6}$/.test(code)} className={styles.submitButton}>{busy ? (sw ? "Subiri…" : "Please wait…") : (sw ? "Thibitisha na ingia" : "Verify and sign in")}</button>
      <button type="button" disabled={busy || restart || cooldown > 0} className={styles.textButton} onClick={() => { void act("resend"); }}>{sw ? "Tuma code nyingine" : "Send another code"}{cooldown > 0 ? ` (${cooldown}s)` : ""}</button>
      <button type="button" disabled={busy} className={styles.textButton} onClick={() => { void act("cancel"); }}>{sw ? "Rudi kwenye kuingia" : "Back to sign in"}</button>
    </form>
  );
}
