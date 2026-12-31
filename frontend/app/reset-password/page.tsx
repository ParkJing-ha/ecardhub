"use client";

import { useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import AuthLayout from "@/components/auth/AuthLayout";
import { isStrongPassword, PasswordStrength } from "@/components/auth/PasswordStrength";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import styles from "@/components/auth/AuthLayout.module.css";

function errorText(data: Record<string, unknown>): string {
  return Object.values(data).flatMap((value) => Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : []).join(" ") || "Unable to complete your request.";
}

export default function ResetPasswordPage() {
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const copy = sw ? {
    eyebrow: "Usalama wa akaunti",
    title: "Badili nenosiri",
    requestDescription: "Thibitisha barua pepe au namba ya simu iliyosajiliwa ili kuweka nenosiri jipya.",
    confirmDescription: "Weka code ya tarakimu sita kisha chagua nenosiri jipya. Code inaisha baada ya dakika 10.",
    doneDescription: "Nenosiri lako limebadilishwa. Ingia kwa kutumia nenosiri jipya.",
    method: "Njia ya uthibitisho",
    email: "Barua pepe",
    sms: "SMS",
    registeredEmail: "Barua pepe iliyosajiliwa",
    registeredPhone: "Namba ya simu iliyosajiliwa",
    emailPlaceholder: "wewe@example.com",
    phonePlaceholder: "0749 717 702",
    emailHint: "Tutakutumia code ya kurejesha nenosiri kwa barua pepe.",
    smsHint: "Angalia ujumbe wa SMS. Usimpe mtu code yako.",
    code: "Code ya uthibitisho",
    newPassword: "Nenosiri jipya",
    confirmPassword: "Thibitisha nenosiri",
    mismatch: "Nenosiri hazilingani.",
    wait: "Subiri…",
    send: "Tuma code ya uthibitisho",
    reset: "Thibitisha na badili nenosiri",
    change: "Omba code nyingine au badili njia",
    signIn: "Ingia",
    backToSignIn: "Unakumbuka nenosiri?",
    showPassword: "Onyesha nenosiri",
    hidePassword: "Ficha nenosiri",
  } : {
    eyebrow: "Account security",
    title: "Reset password",
    requestDescription: "Verify the email address or phone number saved on your account to choose a new password.",
    confirmDescription: "Enter the six-digit code and choose a new password. The code expires after 10 minutes.",
    doneDescription: "Your password has been reset. Sign in with your new password.",
    method: "Verification method",
    email: "Email",
    sms: "SMS",
    registeredEmail: "Registered email address",
    registeredPhone: "Registered phone number",
    emailPlaceholder: "you@example.com",
    phonePlaceholder: "0749 717 702",
    emailHint: "We’ll send your recovery code by email.",
    smsHint: "Look for an SMS. Never share your code.",
    code: "Verification code",
    newPassword: "New password",
    confirmPassword: "Confirm password",
    mismatch: "Passwords do not match.",
    wait: "Please wait…",
    send: "Send verification code",
    reset: "Verify and reset password",
    change: "Request a new code or change method",
    signIn: "Sign in",
    backToSignIn: "Remember your password?",
    showPassword: "Show password",
    hidePassword: "Hide password",
  };

  const [channel, setChannel] = useState("email");
  const [identifier, setIdentifier] = useState("");
  const [requestId, setRequestId] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const canReset = /^[0-9]{6}$/.test(code) && isStrongPassword(password) && password === confirmPassword;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (requestId && !canReset)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/auth/password-recovery/${requestId ? "confirm" : "request"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestId
          ? { request_id: requestId, code, password, confirm_password: confirmPassword }
          : { channel, identifier: identifier.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(errorText(data));
      if (requestId) {
        setDone(true); setPassword(""); setConfirmPassword(""); setCode(""); setRequestId("");
        setMessage(copy.doneDescription);
      } else {
        if (typeof data.request_id !== "string") throw new Error(sw ? "Imeshindikana kuanza kurejesha nenosiri." : "Unable to start password recovery.");
        setRequestId(data.request_id);
        setMessage(data.message);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : (sw ? "Imeshindikana kuwasiliana na seva. Jaribu tena." : "Unable to reach password recovery. Please try again."));
    } finally { setBusy(false); }
  }

  return (
    <AuthLayout>
      <div className={styles.authContent}>
        <header className={styles.formIntro}>
          <p className={styles.formEyebrow}>{copy.eyebrow}</p>
          <h1 className={styles.formTitle}>{copy.title}</h1>
          {!done && <p className={styles.formDescription}>{requestId ? copy.confirmDescription : copy.requestDescription}</p>}
        </header>
        {message && <p role="status" className={styles.formStatus}>{message}</p>}
        {error && <p role="alert" className={styles.formError}>{error}</p>}
        {!done && <form className={styles.formStack} onSubmit={submit}>
          {!requestId ? <>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="recovery-channel">{copy.method}</label>
              <select id="recovery-channel" value={channel} disabled={busy} onChange={(event) => { setChannel(event.target.value); setIdentifier(""); }} className={styles.selectInput}>
                <option value="email">{copy.email}</option><option value="sms">{copy.sms}</option>
              </select>
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="recovery-contact">{channel === "email" ? copy.registeredEmail : copy.registeredPhone}</label>
              <input id="recovery-contact" type={channel === "email" ? "email" : "tel"} autoComplete={channel === "email" ? "email" : "tel"} required maxLength={254} value={identifier} onChange={(event) => setIdentifier(event.target.value)} disabled={busy} className={styles.textInput} placeholder={channel === "email" ? copy.emailPlaceholder : copy.phonePlaceholder} />
              <p className={styles.fieldHint}>{channel === "email" ? copy.emailHint : copy.smsHint}</p>
            </div>
          </> : <>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="recovery-code">{copy.code}</label>
              <input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))} disabled={busy} className={styles.textInput} />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="new-password">{copy.newPassword}</label>
              <div className={styles.inputWithToggle}>
                <input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} className={styles.textInput} />
                <button type="button" className={styles.passwordToggle} aria-label={showPassword ? copy.hidePassword : copy.showPassword} aria-controls="new-password" onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
              </div>
              <PasswordStrength password={password} language={language} />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="confirm-password">{copy.confirmPassword}</label>
              <input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} disabled={busy} className={styles.textInput} />
              {confirmPassword && password !== confirmPassword && <p className={styles.fieldHint} role="alert">{copy.mismatch}</p>}
            </div>
          </>}
          <button type="submit" disabled={busy || (requestId ? !canReset : !identifier.trim())} className={styles.submitButton}>
            {busy ? copy.wait : requestId ? copy.reset : copy.send}
          </button>
          {requestId && <button type="button" disabled={busy} className={styles.textButton} onClick={() => { setRequestId(""); setCode(""); setPassword(""); setConfirmPassword(""); setMessage(""); setError(""); }}>{copy.change}</button>}
        </form>}
        {done && <Link href="/auth?mode=login" className={`${styles.submitButton} ${styles.doneLink}`}>{copy.signIn}</Link>}
        {!done && <p className={styles.modePrompt}>{copy.backToSignIn}{" "}<Link href="/auth?mode=login" className={styles.inlineAction}>{copy.signIn}</Link></p>}
      </div>
    </AuthLayout>
  );
}
